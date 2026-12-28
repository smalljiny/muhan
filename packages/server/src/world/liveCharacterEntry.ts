import type { Character, ObjectInstance, RoomNode } from 'shared'
import { characterPatchSchema } from '../repo/characterSchemas.js'
import type { LiveCharacter, LiveCharacterRegistry } from './liveCharacterRegistry.js'
import type { PresenceJoinContext, PresenceLeaveContext } from './presence.js'
import type { MoveActor } from './moveTypes.js'
import type { EntryLogger } from './entryLogger.js'
import { hasFlag } from './door.js'
import { overlayPendingObjects } from './overlayPendingObjects.js'
import { RONMAR } from './roomFlags.js'

/**
 * 라이브 캐릭터 진입 코어 — hydrate(로드) / place(방 배치) / release(퇴장)를 담당한다.
 *
 * 책임 분리(D-G):
 *  - hydrate는 **부수효과 없는 비동기 로드**다(D-G 2). 레지스트리 등록·occupants 변경을 하지 않고
 *    `LiveCharacter`만 조립해 돌려준다. 등록·배치는 동기 caller(place)의 몫이다.
 *  - 재접속은 재로드하지 않는다(D-G 1). 이미 등록된 엔트리는 findById 없이 그대로 반환해,
 *    아직 영속되지 않은 currentRoom(라이브 in-place 갱신값)을 디스크 문서로 덮어쓰지 않는다.
 *  - place/release는 동기이며 occupants Set을 in-place 변경한다(worldGraph 승인 carve-out).
 *    release의 순서 계약은 `relocateOccupant`의 leave 방송 → 점유 제거 → onRoomLeft 구간을 미러한다 — (점유 시) broadcastLeave(exited)
 *    → occupants.delete → onRoomLeft. delete가 onRoomLeft보다 반드시 선행한다(leave-hook은 빈 방을
 *    전제로 비활성화한다).
 *
 * 모든 의존성은 파라미터로 주입한다(T3.5 — 전역 조회 없음).
 *
 * ## 인벤토리 로드 — 세션 진입에서 1회
 * hydrate가 `characterRepo.hydrateInventory`를 함께 호출해 소유 아이템 인스턴스를 라이브 엔트리에
 * 싣는다. 진입에서 한 번 다 읽어 두는 이유는 **명령 핸들러의 동기 계약을 지키기 위해서**다
 * (`ws/commandHandler.ts`의 `CommandHandler`는 `ServerEvent | undefined`를 동기 반환한다). 핸들러가 인벤을
 * 그때그때 DB에서 읽으면 async가 되고, 상태 변형과 dirty 표시 사이에 정지점이 생겨 중간 상태가
 * 다른 명령에 노출된다.
 *
 * 조기 반환(이미 등록된 엔트리)은 인벤을 **재로드하지 않는다**(D-G 1의 확장). 재로드하면 아직
 * 영속되지 않은 라이브 변경(연마로 소모된 비법서 등)이 디스크 스냅샷으로 되살아나 아이템이 복제된다.
 *
 * 엔트리가 완전히 release된 뒤(grace 만료·정상 종료)의 재진입은 저장소 인벤을 다시 읽되, objects
 * 라우트의 **미영속 스냅샷을 겹친다**(D15, `overlayPendingObjects`). 줍기 등은 `markObjectDirty`로 문서
 * upsert를, 연마 소모는 `markObjectDeleted`로 툼스톤을 같은 `objects` 라우트에 쌓는다. release 뒤 flush
 * 전에 재진입하면 저장소에는 아직 그 변경이 없으므로, 겹치지 않으면 새 줍기가 사라지고 삭제 대기 중인
 * 비법서가 되살아난다(복제). 캐릭터 문서의 pending overlay(#124)와 같은 구조다.
 *
 *  - **선형화 지점**: `peekPendingObjects()`는 `peekPendingCharacter`와 같은 동기 구간에서, 저장소
 *    조회 await **전에** 읽는다. 뒤에 읽으면 그 사이 ack된 write가 pending에서 빠지는데 이미 발행된
 *    조회 결과에도 없어 변경이 통째로 사라진다. 반대 순서의 최악은 이미 저장된 값을 같은 값으로 덮는 것뿐이다.
 *    hydrate의 순서는 (1) 레지스트리 조기 반환 → (2) `await whenUnfenced(characterId)`(은행 금화 fence
 *    해제 대기) → (3) 레지스트리 재확인(대기 중 등록됐으면 그 엔트리 반환, D-G 1) → (4) 동기 선형화 구간
 *    (`peekPendingCharacter`·`peekPendingObjects`) → (5) `findById`다. fence 대기를 선형화 구간 **앞**에 두는
 *    이유: fence가 열린 동안 은행 트랜잭션이 커밋할 금화는 아직 pending에도 저장소에도 없으므로, 그 사이에
 *    읽으면 커밋 전 금화로 라이브 엔트리를 만들고 다음 flush가 커밋 결과를 되돌린다. 대기 뒤에는 새 await
 *    없이 곧바로 peek하므로 선형화 구간의 동기성은 그대로다.
 *  - **겹치기 규칙**: 툼스톤 id는 제외, owner가 이 캐릭터인 문서는 추가·교체, owner가 다른 주체인
 *    문서는 제외(저장소에 남은 옛 소유 문서까지 빠진다). 검증 실패 스냅샷은 error 1건 뒤 그 건만 건너뛴다.
 *  - **순서**: 결과를 `compareInventoryOrder`(이름 → adjustment → `_id` 바이트) 오름차순으로 정렬한다 —
 *    라이브 삽입(`insertByInventoryOrder`)과 같은 전순서라 재접속·flush 전후로 서수가 바뀌지 않는다.
 *
 * 은행 소유(`owner.type === 'bank'`) 조회의 pending 반영은 범위 밖이다 — 은행 서비스가 아직 연결되지 않았다.
 *
 * ### 진입 비용 추적 임계(OQ3)
 * 지금은 측정하지 않는다 — `objects`에 캐릭터 소유 문서를 만드는 경로(줍기·시드)가 아직 없어 측정
 * 모집단이 0이고, 추가 비용은 `{owner.type, owner.id, _id}` 인덱스가 정렬까지 제공하는
 * **세션당 find 1회**다(진입 왕복 1→2 — 현재 `findById` 뒤에 순차 await이라 지연이 더해진다.
 * 임계 초과 시 첫 후보는 두 조회의 `Promise.all` 병렬화다).
 * 아래 둘 중 하나가 관측되면 측정 토픽을 연다:
 *  - 캐릭터당 소유 object 문서 수 p95 > **50건**
 *  - 세션 진입(hydrate) p95 > **200ms**
 *
 * ### 인벤 서수 순서
 * 오라클 인벤 리스트(`first_obj`)는 도착 순서가 아니라 **이름 정렬 삽입 리스트**다
 * (`add_obj_crt`, `legacy/muhan/src/player.c:857-898`: `strcmp(name)` 오름차순 삽입, 동명일 때
 * `adjustment` 오름차순). 포트는 같은 순서를 `items/inventoryOrder.ts`의 `compareInventoryOrder`로
 * 재현한다 — 1차 이름(EUC-KR 바이트, `compareEucKr`), 2차 `adjustment`, 3차 `_id` UTF-8 바이트.
 * 진입은 저장소 결과(`findByOwner`의 `_id` 오름차순 — 결정적 조회 순서일 뿐 서수 계약이 아니다)를
 * 겹친 뒤 이 전순서로 정렬하고, 줍기·꺼내기·사기는 같은 전순서 자리에 삽입한다.
 *
 * 남는 차이(D4): 오라클은 저장 파일이 리스트 순서를 보존하고 (이름, adjustment) 동률이면 나중 획득이
 * 뒤다. 포트 소지품은 문서별 저장이라 순서를 저장하지 않고 진입 때 다시 정렬한다. 3차 키 `_id`는 획득
 * 때 만든 ObjectId(시간 순)라 대부분 획득 순서와 같지만, 다음은 동명 아이템 사이에서 오라클과 다를 수 있다.
 *  - 비 ObjectId `_id`(`seed-book` 등) — `_id` 바이트 순서가 획득 순서와 다르다.
 *  - 수리(`adjustment = 0`)처럼 제자리에서 바뀐 아이템 — 라이브 위치는 그대로지만 재접속 뒤 정렬
 *    위치로 옮겨진다(오라클은 저장 순서를 보존한다).
 * 규칙과 남은 차이의 기준 문서는 `docs/specs/name-matching.md`다.
 *
 * ## 오프라인 타이머 보정 (#250)
 * 저장소에서 새로 읽는 hydrate만 `delta = now - lastSeenTick > 0`이면 주입된 `shiftTimers`로 버프·
 * 상태이상·은신의 `until`을 `delta`만큼 민다. 오라클 `init_ply`(player.c:121-126)가 오프라인 시간
 * `tdiff`만큼 `lasttime[].ltime`을 밀어 남은 효과를 이어 주는 것에 대응한다 — 오프라인 동안 타이머는 멈춘다(D3).
 *
 *  - **순서**: pending overlay **뒤**(아직 flush되지 않은 스냅샷의 `lastSeenTick`이 기준이다),
 *    orphan 폴백 **앞**(폴백은 보정된 캐릭터에 시작 방만 얹는다).
 *  - **보정 없음**: 레지스트리에 남은 재접속(오프라인이 아니다 — D10·D-G 1), `lastSeenTick` 부재
 *    (스탬프 이전 문서 — G5), `delta <= 0`(같은 틱 재진입·시계 역행 — D5).
 *  - **lastSeenTick 맞춤**: 저장소에서 새로 읽은 캐릭터는 보정 여부(위 "보정 없음" 포함)와 관계없이
 *    반환 전에 `lastSeenTick`을 같은 `now`로 맞춘다. `now()`는 hydrate당 1회만 읽는다. 레지스트리 hit은
 *    건드리지 않는다.
 *  - **일관성(§3.3)**: 라이브 메모리의 `(until, lastSeenTick)` 짝은 진입 시점부터 서로 맞는다 — 밀린
 *    `until`과 그 기준 `now`를 함께 든다. 그래서 `now` 없이 만든 스냅샷 팩토리(라이브 값을 그대로
 *    싣는다)가 생겨도 다음 hydrate가 같은 오프라인 구간을 두 번 보정하지 않는다. 보정 결과는 즉시
 *    저장하지 않는다(`markDirty` 호출 없음). 다음 스냅샷이 밀린 `until`과 새 `lastSeenTick`을 함께
 *    실으므로, 그 전에 크래시해도 저장소는 옛 `until`·옛 `lastSeenTick` 쌍을 유지해 다음 hydrate가
 *    같은 보정을 다시 한다.
 *  - 이동 규칙(대상 필드·무기한 센티널)은 `character/timerShift.ts`가 정하고 연결 계층이 주입한다(D11).
 *
 * ## 남의 집에서 접속 (private-house-invite §3.5)
 * orphan 폴백 바로 다음에 방을 한 번 더 본다. 사유지의 번호가 내 집 번호와 다르면 시작 방으로 바꾼다
 * (player.c:115-117). 명단과 계급은 보지 않는다. 레지스트리에 남은 재접속은 그 자리에 둔다.
 *
 * ## 낡음 판정 (#421)
 * hydrate가 읽는 사이 다른 세션이 들어왔다 나가면 손에 쥔 결과는 그 세션의 변경을 모른다. 캐릭터별 종결
 * 횟수를 `release`가 레지스트리에서 지우는 동기 구간에서 올리고, hydrate가 선형화 구간에서 읽은 횟수를
 * 결과와 짝짓는다. `isFresh`는 라이브에 있거나 짝이 지금 횟수와 같을 때만 참이다. `captureRelease`는
 * 콜백 안에서 종결된 캐릭터의 마지막 엔트리를 돌려준다.
 */

/**
 * 개발용 기본 시작 방. 캐릭터 생성 기본값(auth/characterStartDefaults의 START_ROOM=1)을 미러한다.
 * 완전한 스폰 정책(레벨·종족·소속별 시작지)은 이 토픽 범위 밖이며, orphan currentRoom의
 * 안전 폴백 단일 홈으로만 쓴다.
 */
export const DEFAULT_START_ROOM = 1

export interface LiveCharacterEntryDeps {
  /**
   * 캐릭터 문서·인벤토리 로더. 두 메서드만 요구한다(최소 인터페이스) — `hydrateInventory`는
   * `object.owner` 역참조로 소유 인스턴스를 파생하는 조회 경로다(단일 소유권의 출처는 owner다).
   */
  readonly characterRepo: {
    findById(id: string): Promise<Character | null>
    hydrateInventory(id: string): Promise<ObjectInstance[]>
  }
  readonly liveRegistry: LiveCharacterRegistry
  readonly resolveRoom: (roomId: number) => RoomNode | undefined
  readonly onRoomEntered: (room: RoomNode, actor: MoveActor) => void
  readonly onRoomLeft: (room: RoomNode, actor: MoveActor) => void
  /**
   * 가 본 방 기록기(던지지 않는다). place가 이미 점유자라 훅 없이 돌아가는 갈래에서만 부른다. 새로 배치할 때는
   * `onRoomEntered`가 기록한다. 지역 배치가 없으면 없다.
   */
  readonly recordExploredRoom?: (room: RoomNode, characterId: string) => void
  /**
   * 접속 진입 방송 seam — place가 **새로** 점유자를 추가한 직후(onRoomEntered 앞) `entered` 문맥으로
   * 부른다. 재접속 멱등 경로에서는 부르지 않는다.
   *
   * **필수 필드다**(optional 아님). 이동 경로(`TryMoveDeps.broadcastJoin`)와 같은 방송기를 연결해야
   * 진입이 같은 방 점유자에게 통지된다 — 연결 누락을 타입으로 차단한다. 전송이 없는 호출자는
   * `noopBroadcastJoin`을 넘긴다.
   */
  readonly broadcastJoin: (room: RoomNode, actor: MoveActor, ctx: PresenceJoinContext) => void
  /**
   * 접속 종료 방송 seam — release가 실제 점유를 해제할 때만(방 해석 + 점유 집합에 있음) delete 직전에
   * `exited` 문맥으로 부른다. 호출 시점에 actor는 아직 점유자이고 레지스트리에도 남아 있다.
   *
   * **필수 필드다**. 전송이 없는 호출자는 `noopBroadcastLeave`를 넘긴다.
   */
  readonly broadcastLeave: (room: RoomNode, actor: MoveActor, ctx: PresenceLeaveContext) => void
  /**
   * 미영속(write-behind) 캐릭터 스냅샷 조회 seam — `SaveEngine.peekPending('characters', id)`을
   * 연결 지점에서 1회 좁힌 것이다. 보유하지 않으면 `undefined`.
   *
   * **필수 필드다**(optional 아님). 미주입이면 hydrate가 DB 문서만 읽어 아직 flush되지 않은 진행도를
   * 되돌리는데(#124), 그 실패는 예외도 로그도 남기지 않는다 — 연결 누락을 타입으로 차단한다.
   *
   * 반환값은 tracker가 보관한 **라이브 참조일 수 있다**. 읽기만 하고 mutate하지 않는다.
   */
  readonly peekPendingCharacter: (characterId: string) => unknown
  /**
   * objects 라우트의 미영속 스냅샷 조회 seam — `SaveEngine.peekPendingObjects()` 위임(D15). 원소는
   * id당 1건의 문서(upsert 대기) 또는 툼스톤(삭제 대기)이며, 순서는 계약이 아니다.
   *
   * **필수 필드다**. 미주입이면 엔트리 해제 뒤 flush 전 재진입이 저장소 인벤만 읽어 새 줍기가 사라지고
   * 삭제 대기 중인 비법서가 되살아난다(복제) — 예외도 로그도 없는 실패라 연결 누락을 타입으로 차단한다.
   *
   * 반환은 검증 전 원시 스냅샷(`unknown`)이고 라이브 참조일 수 있다. 소비 지점(hydrate의 overlay)이
   * 스키마로 검증하며, 읽기만 하고 mutate하지 않는다.
   */
  readonly peekPendingObjects: () => ReadonlyArray<unknown>
  /**
   * 금화 fence 해제 대기 seam — `SaveEngine.whenUnfenced('characters', id)`를 연결 지점에서 1회 좁힌 것이다.
   * fence가 없으면 즉시 resolve한다. hydrate가 레지스트리 조기 반환 뒤, 동기 선형화 구간 **전에** 기다린다.
   *
   * **필수 필드다**(`peekPendingCharacter` 선례). 미주입이면 은행 트랜잭션이 진행 중인 캐릭터의 재진입이
   * 커밋 전 금화를 읽어, 다음 flush가 커밋된 입금·출금을 되돌린다 — 예외도 로그도 없는 실패라 연결
   * 누락을 타입으로 차단한다.
   */
  readonly whenUnfenced: (characterId: string) => Promise<void>
  /**
   * 현재 절대 틱 조회 seam — 연결 지점이 `bundle.now`(WorldClock)를 넘긴다. hydrate가 저장소에서 새로
   * 읽을 때만 1회 불러 오프라인 경과 `delta = now - lastSeenTick`을 계산하고 반환 캐릭터의 `lastSeenTick`으로
   * 쓴다(레지스트리 재접속은 부르지 않는다).
   *
   * **필수 필드다**. 미주입이면 오프라인 보정이 조용히 빠진다 — 연결 누락을 타입으로 차단한다.
   */
  readonly now: () => number
  /**
   * 오프라인 타이머 이동 seam — 연결 지점이 `character/timerShift.ts`의 `shiftCharacterTimers`를 넘긴다.
   * `delta`(`now - lastSeenTick`)가 0보다 클 때만 호출되며, 입력을 바꾸지 않고 새 캐릭터를 돌려줘야 한다.
   *
   * **필수 필드다**. 미주입이면 오프라인 보정이 조용히 빠진다 — 연결 누락을 타입으로 차단한다.
   * 직접 import하지 않고 주입받는 이유는 순환 회피다(D11): `timerShift`는 `combat/statusEffects`를,
   * 그것은 `world/hexFlags`를 import하므로 `world → character → combat → world` 순환이 생긴다.
   */
  readonly shiftTimers: (character: Character, delta: number) => Character
  /** 집 번호 조회. 번호가 없는 캐릭터는 0이고, 이 조회가 없는 조립은 모두 0으로 봐 집주인도 시작 방으로 옮긴다. */
  readonly houseIdOf?: (characterId: string) => number
  readonly logger: EntryLogger
}

export interface LiveCharacterEntry {
  hydrate(characterId: string): Promise<LiveCharacter>
  /**
   * 배치하고 **유효 라이브 엔트리**를 반환한다. 기준은 등록된 엔트리, 없으면 인자 `live`다. 기준이 이미 자기 방의
   * 점유자면 가 본 방만 기록하고 배치는 멱등 no-op이다. 겹친 hydrate에서 인자는 방까지 옛 값인 사본일 수 있어
   * 그 뒤 투영은 반환값을 쓴다.
   */
  place(live: LiveCharacter): LiveCharacter
  release(characterId: string): void
  /**
   * `live`로 배치해도 되는지 답한다 — 그 캐릭터가 라이브에 있으면(기준은 라이브 엔트리다) 참, 없으면
   * hydrate가 돌려준 객체이고 그 읽기 뒤에 종결이 없었을 때만 참이다.
   */
  isFresh(live: LiveCharacter): boolean
  /**
   * `run`을 동기로 실행하고, 그 안에서 `characterId`가 종결됐으면 지우기 직전에 등록돼 있던 엔트리를
   * `released`로 준다. `run`이 던지면 그대로 던진다. `run`이 반환한 뒤의 종결은 잡지 않는다.
   */
  captureRelease<T>(
    characterId: string,
    run: () => T,
  ): { readonly result: T; readonly released: LiveCharacter | undefined }
}

/** 진행 중인 `captureRelease` 한 건. 중첩되면 `outer`로 바깥 호출을 잇는다. */
interface ReleaseCapture {
  readonly characterId: string
  readonly outer: ReleaseCapture | undefined
  released: LiveCharacter | undefined
}

/**
 * 저장소 문서 위에 미영속 pending 스냅샷을 덮는다(#124).
 *
 * 영속 경로(`CharacterRepository.updateById`)와 **같은 스키마 인스턴스**로 검증한다 — 재파생하면
 * overlay가 받아들인 patch와 flush가 저장할 patch가 갈라진다. 검증 실패는 던지지 않고 error 1건을
 * 남긴 뒤 저장소 문서로 폴백한다: 진행도 일부를 잃는 것이 진입 자체를 막는 것보다 낫다.
 *
 * `_id`는 항상 요청한 `characterId`로 고정한다. `peekPending`이 이미 `_id`를 벗겨 주지만, 스냅샷이
 * 엉뚱한 `_id`를 들고 있을 때 라이브 엔트리의 신원이 바뀌면 이후 모든 마킹·해석이 잘못된 키로 간다.
 */
function overlayPendingCharacter(
  stored: Character,
  pending: unknown,
  characterId: string,
  logger: EntryLogger,
): Character {
  if (pending === undefined) return stored

  const parsed = characterPatchSchema.safeParse(pending)
  if (!parsed.success) {
    logger.error(
      { characterId, issues: parsed.error.issues },
      'hydrate: pending 캐릭터 스냅샷 검증 실패 — 저장소 문서로 폴백',
    )
    return stored
  }

  // 값이 undefined인 키를 떨군다. zod의 .partial()은 키가 존재하면 값이 undefined여도 출력에
  // 남기므로, 그대로 spread하면 `{ gold: undefined }` 같은 patch가 stored의 필수 필드를 지운다.
  // 타입은 number인데 런타임 값이 undefined인 캐릭터가 라이브 레지스트리에 들어가고, 이후 전투·
  // 경제 규칙이 NaN을 뿜으며 다음 flush가 그 undefined를 $set한다 — 전 구간이 조용한 실패다.
  //
  // 현재 producer(`snapshotCharacter`)는 그런 키를 만들지 않는다고 자기 파일에 명시하지만,
  // 원시 `markDirty` seam이 열려 있어 신규 호출처가 그 계약 밖의 값을 넣을 수 있다.
  // stored 사본에 정의된 값만 얹는 단일 패스다. Object.fromEntries는 인덱스 시그니처를 돌려줘
  // 병합이 컴파일러 검사 밖으로 나가고, 사본 후 delete는 V8이 객체를 dictionary mode로 전이시켜
  // 정작 이 가드가 존재하는 이유인 방어 경로에서 가장 느리다. 이 형태는 두 문제가 모두 없다.
  const merged: Character = { ...stored }
  for (const key of Object.keys(parsed.data) as (keyof Character)[]) {
    const value = parsed.data[key]
    if (value !== undefined) (merged as Record<string, unknown>)[key] = value
  }

  // pending은 앞으로 영속될 라이브 참조일 수 있어 오염시키면 안 된다. merged는 stored 사본이고,
  // 얹는 값도 safeParse가 배열·객체를 전부 새로 만들어 준 것이라 중첩 컨테이너(stats·spells·
  // realm·buffs)까지 참조가 끊긴다. 이 성질이 깨지면 라이브 캐릭터의 in-place 변이(전투·health-pulse가
  // hpCurrent를 직접 바꾼다)가 곧 flush될 스냅샷을 오염시킨다.
  merged._id = characterId
  return merged
}

/**
 * 오프라인 경과만큼 영속 타이머를 밀고 `lastSeenTick`을 `nowTick`으로 맞춘 새 캐릭터를 돌려준다(#250, D3·D5).
 *
 * `lastSeenTick`이 없으면(스탬프 이전 문서 — G5) 또는 `delta <= 0`이면(같은 틱 재진입·시계 역행 — D5)
 * `shiftTimers`를 부르지 않는다. 그 밖에는 `delta = nowTick - lastSeenTick > 0`으로 부른다. 어느 경우든
 * 결과의 `lastSeenTick`은 `nowTick`이다(파일 상단 "lastSeenTick 맞춤" — §3.3 짝 일관성). 입력은 바꾸지 않는다.
 */
function shiftOfflineTimers(
  character: Character,
  nowTick: number,
  shiftTimers: LiveCharacterEntryDeps['shiftTimers'],
): Character {
  const delta = character.lastSeenTick === undefined ? 0 : nowTick - character.lastSeenTick
  const shifted = delta > 0 ? shiftTimers(character, delta) : character
  return { ...shifted, lastSeenTick: nowTick }
}

/** 번호가 `houseId`와 다른 사유지인지 답한다. 번호 없는 사유지는 0이다. */
function isOthersHouse(room: RoomNode, houseId: number): boolean {
  return hasFlag(room.flags, RONMAR) && (room.special ?? 0) !== houseId
}

/** live.character에서 이동/배치용 MoveActor를 파생한다. */
function toActor(character: Character): MoveActor {
  return { characterId: character._id, currentRoomId: character.currentRoom }
}

export function createLiveCharacterEntry(deps: LiveCharacterEntryDeps): LiveCharacterEntry {
  // 지우지 않는다 — 0으로 돌아가면 진행 중인 읽기가 다시 최신으로 보인다. 크기는 캐릭터 수로 제한된다.
  const releaseCounts = new Map<string, number>()
  // 엔트리 객체가 키인 WeakMap이라 배치되지 않고 버려진 결과는 메모리에 남지 않는다.
  const readCounts = new WeakMap<LiveCharacter, number>()
  let capture: ReleaseCapture | undefined

  const releaseCountOf = (characterId: string): number => releaseCounts.get(characterId) ?? 0
  const pairWithCount = (live: LiveCharacter, count: number): LiveCharacter => {
    readCounts.set(live, count)
    return live
  }

  return {
    async hydrate(characterId) {
      // D-G 1: 재접속은 재로드하지 않는다. 등록된 엔트리를 그대로 반환한다.
      const existing = deps.liveRegistry.get(characterId)
      if (existing !== undefined) return pairWithCount(existing, releaseCountOf(characterId))

      // 금화 fence 해제 대기 — 선형화 구간 **앞**이다. fence 중 커밋될 금화는 아직 pending·저장소 어디에도
      // 없으므로, 기다리지 않고 읽으면 커밋 전 금화로 엔트리를 만들어 다음 flush가 커밋을 되돌린다.
      await deps.whenUnfenced(characterId)

      // 대기 중 다른 경로(겹친 hydrate의 place 등)로 등록됐으면 그 엔트리를 쓴다(D-G 1) — 재로드하면
      // 그 엔트리의 미영속 라이브 변경을 디스크 문서로 덮는다.
      const registered = deps.liveRegistry.get(characterId)
      if (registered !== undefined) return pairWithCount(registered, releaseCountOf(characterId))

      // 선형화 지점(§8.5): pending 조회를 **동기로 먼저** 끝낸다. findById를 await한 뒤에 읽으면
      // 그 사이 in-flight write가 ack되어 pending이 사라지고, 이미 낡은 문서를 손에 쥔 채 "미영속
      // 없음"으로 판정해 진행도가 되돌아간다. 반대 순서는 최악이라도 이미 저장된 값을 다시 덮는 것뿐이다.
      // objects pending도 **같은 동기 구간**에서 읽는다(D15) — hydrateInventory await 뒤에 읽으면 그 사이
      // ack된 upsert·툼스톤이 pending에서도 사라지고 이미 낡은 인벤 조회 결과에도 없어 같은 창이 열린다.
      const pending = deps.peekPendingCharacter(characterId)
      const pendingObjects = deps.peekPendingObjects()
      // 종결 횟수도 같은 동기 구간에서 읽는다 — 뒤에 읽으면 조회 중의 종결을 놓친다.
      const readCount = releaseCountOf(characterId)

      const stored = await deps.characterRepo.findById(characterId)
      if (stored === null) {
        throw new Error(`hydrate: character not found: ${characterId}`)
      }

      // overlay는 orphan 폴백보다 **앞**에 온다 — pending의 새 currentRoom이 유효한데 저장소 문서의
      // 것이 orphan이면, 순서가 뒤집힐 경우 멀쩡한 위치를 버리고 시작 방으로 되돌린다.
      const overlaid = overlayPendingCharacter(stored, pending, characterId, deps.logger)

      // 오프라인 타이머 보정 — overlay **뒤**(pending의 lastSeenTick이 기준), orphan 폴백 **앞**에 둔다.
      // now는 hydrate당 1회만 읽는다 — delta 계산과 lastSeenTick 맞춤이 같은 틱을 써야 짝이 맞는다.
      const character = shiftOfflineTimers(overlaid, deps.now(), deps.shiftTimers)

      // 인벤 로드 — 진입당 정확히 1회(OQ3 상한). findById 뒤에 두어 미존재 캐릭터에는 조회하지
      // 않는다(순차 왕복 2회). 아래 반환 지점들이 이 결과를 공유하므로 orphan 폴백도 인벤을 싣는다.
      // 저장소 인벤 위에 미영속 objects(upsert·툼스톤)를 겹친다(D15).
      const inventory = overlayPendingObjects(
        await deps.characterRepo.hydrateInventory(characterId),
        pendingObjects,
        characterId,
        deps.logger,
      )

      // T3.2 orphan 폴백 — currentRoom이 미해석이면 DEFAULT_START_ROOM으로 교정한다.
      // 라이브 엔트리의 단일 출처(currentRoom)가 처음부터 유효하도록 불변 교체한다.
      // 전제: DEFAULT_START_ROOM은 월드 그래프에 항상 해석된다(기준 시작 방). 이 전제가 place()의
      // "hydrate가 유효 방을 보장" 계약을 성립시킨다 — 전제가 깨지면 place가 room-not-resolved로 던진다.
      const room = deps.resolveRoom(character.currentRoom)
      if (room === undefined) {
        deps.logger.warn(
          { characterId, orphanRoom: character.currentRoom, fallback: DEFAULT_START_ROOM },
          'hydrate: currentRoom orphan — DEFAULT_START_ROOM으로 폴백',
        )
        const relocated = { ...character, currentRoom: DEFAULT_START_ROOM }
        return pairWithCount({ character: relocated, inventory }, readCount)
      }

      if (isOthersHouse(room, deps.houseIdOf?.(characterId) ?? 0)) {
        deps.logger.warn(
          { characterId, houseRoom: character.currentRoom, fallback: DEFAULT_START_ROOM },
          'hydrate: 번호가 다른 사유지에서 접속 — DEFAULT_START_ROOM으로 옮김',
        )
        const relocated = { ...character, currentRoom: DEFAULT_START_ROOM }
        return pairWithCount({ character: relocated, inventory }, readCount)
      }

      return pairWithCount({ character, inventory }, readCount)
    },

    place(live) {
      const characterId = live.character._id
      // 인자의 방으로 점유를 보면, 그사이 옮겨 간 엔트리를 옛 사본으로 덮고 두 방을 점유한다(#421).
      const target = deps.liveRegistry.get(characterId) ?? live
      const room = deps.resolveRoom(target.character.currentRoom)
      if (room === undefined) {
        // TOCTOU 가드: hydrate(async)가 유효 방을 보장하지만 place(later-sync)까지 사이에 월드 그래프가
        // 바뀌어(방 제거) 미해석이 될 수 있다. 정상 경로에선 도달하지 않으나 죽은 코드가 아니다 — 계약
        // 위반을 조용히 삼키지 않고 크게 던진다(tryMove의 soft NO_EXIT과 달리 여긴 배치 계약 경계다).
        throw new Error(`place: room not resolved: ${target.character.currentRoom}`)
      }

      // 멱등(재접속·겹친 hydrate): 이미 방 점유자면 중복 추가·중복 훅 호출을 하지 않고 기준 엔트리를 돌려준다.
      // 등록만 되고 점유가 없으면 아래에서 배치한다. 재접속도 지금 시야의 방 화면을 받으므로, 들어올 때 어두워
      // 적지 못한 방을 여기서 기록한다.
      if (room.occupants.has(characterId)) {
        deps.recordExploredRoom?.(room, characterId)
        return target
      }

      deps.liveRegistry.register(target)
      room.occupants.add(characterId)
      const actor = toActor(target.character)
      // 진입 방송은 add 뒤(actor가 이미 점유자) · entry-hook 앞 — tryMove의 join → onRoomEntered 미러.
      deps.broadcastJoin(room, actor, { change: 'entered' })
      deps.onRoomEntered(room, actor)
      return target
    },

    release(characterId) {
      const live = deps.liveRegistry.get(characterId)
      if (live === undefined) return // 미등록 characterId는 no-op

      const actor = toActor(live.character)
      const room = deps.resolveRoom(live.character.currentRoom)
      if (room !== undefined) {
        // 실제 점유 해제에만 통지한다 — 점유 집합에 없으면(배치 전 등록 등) 방송하지 않는다.
        // 방송은 delete 직전(actor가 아직 점유자)이다(tryMove의 broadcastLeave 시점 미러).
        if (room.occupants.has(characterId)) {
          deps.broadcastLeave(room, actor, { change: 'exited' })
        }
        // 순서 계약(tryMove 통과 경로 미러): delete가 onRoomLeft보다 선행한다.
        room.occupants.delete(characterId)
        deps.onRoomLeft(room, actor)
      }
      // 위 훅이 엔트리를 교체 등록했을 수 있어 지우기 직전에 다시 읽는다.
      const last = deps.liveRegistry.get(characterId)
      if (last === undefined) return
      deps.liveRegistry.remove(characterId)
      releaseCounts.set(characterId, releaseCountOf(characterId) + 1)
      for (let c = capture; c !== undefined; c = c.outer) {
        if (c.characterId === characterId) c.released = last
      }
    },

    isFresh(live) {
      const characterId = live.character._id
      if (deps.liveRegistry.has(characterId)) return true
      return readCounts.get(live) === releaseCountOf(characterId)
    },

    captureRelease(characterId, run) {
      const outer = capture
      const current: ReleaseCapture = { characterId, outer, released: undefined }
      capture = current
      try {
        const result = run()
        return { result, released: current.released }
      } finally {
        capture = outer
      }
    },
  }
}
