import { matchTarget, type CreatureInstance, type ItemInstance, type RoomNode } from 'shared'
import { F_ISSET, MHIDDN, MINVIS, OHIDDN, OINVIS, PDMINV, PDINVI } from './hexFlags.js'
import { orderOccupants } from './nameOrder.js'
import { detectsInvisible, isInvisibleTo, type ResolveActorFlags } from './occupantVisibility.js'

/**
 * 방 스코프 대상 리졸버 — 오라클 `creature.c:29-60 find_crt`의 가시성 게이트를 얹어 방 안 몬스터·
 * 플레이어를 한글 이름으로 지목한다. 매칭 규칙 자체(4필드 순수 접두 + 서수)는 순수 매처
 * `shared/naming/matchTarget`이 담당하고 이 모듈은 **후보 선별**만 한다.
 *
 * ```c
 * cp = first_ct;
 * while(cp) {
 *     if(cp->crt->class >= CARETAKER && F_ISSET(cp->crt, PDMINV)) {
 *         cp = cp->next_tag;
 *         continue;                                  // 결합 조건 — match++ 안 함
 *     }
 *     if(EQUAL(cp->crt, str) &&
 *        (F_ISSET(ply_ptr, PDINVI) ? 1 : !F_ISSET(cp->crt, MINVIS))) {
 *         match++;
 *         if(match == val) { found = 1; break; }
 *     }
 *     cp = cp->next_tag;
 * }
 * ```
 *
 * ## 게이트는 매칭 **앞**이다 (구현 순서가 곧 계약)
 * 두 게이트 모두 `match++` 앞에 있으므로 걸린 후보는 **서수 슬롯을 소모하지 않는다**. 그래서 이 모듈은
 * 후보 배열을 먼저 거른 뒤 `matchTarget`에 넘긴다(순서 보존). 매칭 *후에* 거르면 투명 후보가 앞에 있을 때
 * `고블린 2`가 엉뚱한 대상을 고른다 — `matchTarget` 헤더가 같은 경계를 반대편에서 기술한다.
 *
 * ## 관찰자 flags는 인자다
 * 리졸버가 `composeCharacterFlags`를 호출하지 않는다 — 호출부(연결 계층)가 합성한 16자 P-flag hex를
 * 넘긴다(`combat/playerState.ts:56,95` 선례). `now` 의존성을 순수 리졸버 밖에 두어 이 모듈이 시간에
 * 무관한 순수 함수로 남는다.
 *
 * ## ⚠ 여기서 **구현하지 않는** 경계 3건 — 소비 토픽이 조립한다
 * `roomView.ts`의 "관찰자 비의존이 봉인한 두 게이트" 주석과 같은 취지다. 누락이 아니라 소유권 분리이며,
 * 여기에 미리 넣으면 소비 토픽의 게이트와 중복·충돌한다.
 *
 * 1. **플레이어 후보 가시성 게이트의 나머지** — 투명(PINVIS) 게이트는 여기서 연결한다: 플레이어 리졸버는 관찰자
 *    (`RoomObserver`)를 받아 관찰자에게 `isInvisibleTo`(`occupantVisibility.ts`)인 점유자를 매칭 **전에** 뺀다 —
 *    서수 슬롯을 소비하지 않고, 관찰자 PDINVI면 통과, 본인은 투명이어도 자기 이름·id로 지목된다(스펙 §3.9 행 4,
 *    D12). 원본 find_crt에는 본인 예외가 없다 — 스펙 G7·§3.9의 의도적 divergence. 은신(PHIDDN)은 거르지 않는다 — 원본 `find_crt`에 은신 게이트가 없어 숨은 사람도 이름으로 지목된다
 *    (목록에서만 빠진다 — `isHiddenFrom`은 표시 경로 전용). DM 투명(PDMINV) 점유자 필터는 켜는 명령이 없어
 *    #206이 표시 경로와 함께 담당한다.
 * 2. **자기 자신 제외** — `command5.c:79`의 `crt_ptr == ply_ptr` 거부는 #121(attack 2단 해석) 몫이다.
 *    플레이어 리졸버는 관찰자 characterId를 받지만 투명 판정의 본인 예외에만 쓰고 후보에서 자신을 빼지 않는다.
 * 3. **`strlen(str) < 2` 거부** — `command5.c:79` 동일 조건(1바이트 접두로 플레이어 지목 차단)도 #121 몫이다.
 *    질의가 빈 문자열이면 `strncmp(a,b,0) === 0`이라 첫 후보에 매치한다(오라클 그대로).
 *
 * 덧붙여 `command5.c:76`은 플레이어 목록 검색 **전에** `cmnd->str[1][0] = up(cmnd->str[1][0])`로 질의 첫
 * 바이트를 대문자화한다(영문 플레이어명 관례, 한글에는 무효). 질의 전처리도 호출부(#121) 책임이라 이
 * 모듈은 질의를 받은 그대로 매처에 넘긴다.
 *
 * 생존 게이트(`hpcur > 0`)도 두지 않는다 — `find_crt`에 없고, 사망 개체 제거는 `creatureDeath`가 담당한다
 * (표시 경로 `roomView.ts`가 별도로 거르는 것과 의도된 비대칭이다). 같은 이유로 `MHIDDN`(은신) 게이트도
 * 없다 — `roomView.isCreatureHidden`은 `MHIDDN`을 거르지만 `find_crt`에는 없어서, **숨은 몬스터는 방
 * 목록에 안 보여도 이름으로는 지목된다**. 오라클 그대로이므로 여기서 맞추지 않는다. id 지목은 다르다
 * (아래 `id 리졸버` 절).
 *
 * ## 서수 기준 순서 — 오라클 이름 정렬 삽입 리스트
 * 오라클 `first_ply`·`first_mon`은 진입한 차례대로 붙이는 리스트가 아니라 **`strcmp` 이름 정렬 삽입 리스트**다
 * (`room.c:17-19` 주석 "alphabetically", `add_ply_rom` room.c:58-72, `add_crt_rom` room.c:246-261).
 * `strcmp`는 EUC-KR 바이트 비교라 이름 비교는 `compareEucKr`로 재현한다.
 *
 * 몬스터(`first_mon`)는 **삽입이 오라클 순서를 만든다** — 초기 방 로드는 `read_rom` 파일 순서이고, 런타임
 * 스폰·리스폰·침공·소환은 `insertCreature`(`nameOrder.ts`, 원본 `add_crt_rom`과 같은 EUC-KR 바이트 비교
 * 삽입)로 들어간다. 그래서 리졸버는 정렬하지 않고 `room.creatures` 배열 순서를 그대로 서수로 쓴다.
 *
 * 플레이어(`first_ply`)는 `room.occupants`(Set)를 `orderOccupants`(`nameOrder.ts`)로 **이름 순서로 읽는다**
 * (이름이 unique라 `first_ply` 정렬 삽입과 같다). Set 자체는 정렬하지 않는다.
 *
 * ## id 리졸버 — id 지목은 대상 해석 단계만 바꾼다(D3)
 * `resolveRoomCreatureById`·`resolveRoomItemById`·`createRoomPlayerByIdResolver`는 이름·서수 매칭 대신
 * id **완전 일치**(접두 매칭 없음, 서수 없음)로 대상을 찾는다. 바뀌는 것은 "누구를 가리키는가"를 정하는
 * 해석 단계뿐이고, 후보 자격은 이름 리졸버가 쓰는 함수(`isCreatureTargetable`·`isItemTargetable`·
 * `resolveTargetableOccupantName`)로 거른다 — 그래서 DM 투명·`MINVIS`·`OINVIS`에 걸린 개체는 id를 알아도 찾히지
 * 않고, 이름이 해석되지 않거나 관찰자에게 투명한 점유자도 id로 지목되지 않는다. 명령의 앞 게이트·뒤 판정은 호출부가 이름
 * 경로와 같은 코드·같은 순서로 태운다.
 *
 * 몬스터와 물건의 id 지목에는 이름 지목에 없는 게이트가 하나 더 있다 — 숨은 몬스터(`MHIDDN`)와 숨은 물건
 * (`OHIDDN`)을 거른다. 월드가 놓아둔 몬스터와 바닥 물건의 id는 `<방 번호>:c<순번>`, `<방 번호>:<순번>`이라 추측할
 * 수 있어서, 거르지 않으면 순번을 차례로 보내 방 목록에 없는 개체의 이름을 알아내거나 물건을 주울 수 있다.
 * 관찰자가 `PDINVI`여도 거른다 — 방 목록이 `PDINVI` 관찰자에게도 숨은 개체를 보내지 않는다.
 * 은신한 사람(`PHIDDN`)과 장면물(`OSCENE`)은 id 지목에서도 거르지 않는다.
 */

/**
 * CARETAKER(초인) 클래스 인덱스 — `mtype.h:103 #define CARETAKER 10`. 모듈 로컬 상수로 둔다
 * (`packages/shared/src/progression/maxResolvers.ts:15` 선례 — 배럴에 노출하지 않는다).
 */
const CARETAKER = 10

/** characterId → 표시 이름 리졸버(라이브 레지스트리 조회 seam). 미접속·미해석 id에는 `undefined`. */
export type ResolveCharacterName = (characterId: string) => string | undefined

/**
 * 플레이어 지목의 관찰자 — 투명 판정(`isInvisibleTo`)의 관찰자 쪽 인자. `flags`는 호출부가 합성한 P-flag hex(PDINVI
 * 판정), `characterId`는 본인 예외(투명한 시전자가 자신을 지목) 판정에 쓴다.
 */
export interface RoomObserver {
  readonly characterId: string
  readonly flags: string
}

/**
 * 방 스코프 플레이어 리졸버 — 질의·관찰자·서수로 방 점유자 characterId를 고른다. 관찰자 자리는 크리처 리졸버의
 * `observerFlags`와 같은 위치다.
 */
export type RoomPlayerResolver = (
  room: RoomNode,
  query: string,
  observer: RoomObserver,
  ordinal?: number,
) => string | undefined

/**
 * 방 스코프 크리처 리졸버 — 질의·관찰자 flags·서수로 방 안 몬스터를 고른다.
 * `RoomPlayerResolver`와 대칭인 명시 계약이다(구현 시그니처에 종속되는 `typeof` 대신).
 */
export type RoomCreatureResolver = (
  room: RoomNode,
  query: string,
  observerFlags: string,
  ordinal?: number,
) => CreatureInstance | undefined

/**
 * 방 스코프 아이템 리졸버 — 질의·관찰자 flags·서수로 방 바닥 아이템을 고른다.
 * `RoomCreatureResolver`와 대칭인 명시 계약이다.
 */
export type RoomItemResolver = (
  room: RoomNode,
  query: string,
  observerFlags: string,
  ordinal?: number,
) => ItemInstance | undefined

/**
 * 방 스코프 크리처 id 리졸버 — instanceId 완전 일치로 방 안 몬스터를 고른다. 이름 경로의 가시성 게이트에 더해
 * 숨은 몬스터(`MHIDDN`)를 거른다.
 */
export type RoomCreatureByIdResolver = (
  room: RoomNode,
  instanceId: string,
  observerFlags: string,
) => CreatureInstance | undefined

/**
 * 방 스코프 아이템 id 리졸버 — instanceId 완전 일치로 방 바닥 아이템을 고른다. 이름 경로의 가시성 게이트에 더해
 * 숨은 물건(`OHIDDN`)을 거른다. 반환값은 `room.items` 원소 참조 그대로다.
 */
export type RoomItemByIdResolver = (
  room: RoomNode,
  instanceId: string,
  observerFlags: string,
) => ItemInstance | undefined

/** 방 스코프 플레이어 id 리졸버 — 방 점유자이고 이름이 해석되며 관찰자에게 투명하지 않은 characterId만 돌려준다. */
export type RoomPlayerByIdResolver = (
  room: RoomNode,
  characterId: string,
  observer: RoomObserver,
) => string | undefined

/**
 * 방 대상 지목 selector — 이름(접두·서수) 지목과 개체 id(완전 일치) 지목 중 하나.
 *
 * 와이어 명령의 지목 필드를 `ws/targetSelector.ts`가 이 형태로 접고, 호출부는 `kind`로 이름 리졸버와 id
 * 리졸버 중 하나를 고른다(D3 — 대상 해석 단계만 갈라진다). 이 모듈에 두는 이유는 `items/` 같은 도메인
 * 계층이 `ws/`를 import하지 않고도 같은 타입을 쓰게 하려는 것이다.
 */
export type RoomTargetSelector =
  | { readonly kind: 'name'; readonly query: string; readonly ordinal?: number }
  | { readonly kind: 'instance'; readonly instanceId: string }

/**
 * `find_crt` 가시성 게이트 — 후보 자격이 있으면 true.
 *
 * ① DM 투명: `class >= CARETAKER`와 비트 10의 **결합(AND)**이다. 어느 한쪽만 참인 몬스터는 후보로 남는다
 *    — `creatures.json` 실측으로 `class >= 10`은 52마리, 비트 10은 50마리지만 교집합은 0건이라
 *    `class` 단독으로 축약하면 52마리가 잘못 스킵된다.
 *
 *    **비트 10의 정체 주의**: C `F_ISSET(p,f)`(mtype.h:566)는 구조체 무관 매크로라 오라클도 몬스터
 *    리스트 순회에서 `F_ISSET(cp->crt, PDMINV)`를 그대로 호출한다. 그런데 `PDMINV`(mtype.h:355)는
 *    P-flag 공간의 "DM Invisibility"이고, 몬스터 flags(M-flag 공간)의 같은 비트 10은 `MFLEER`
 *    (mtype.h:421, "Monster flees")다. 즉 위 "50마리"는 DM 투명이 아니라 `MFLEER` 보유 몬스터다.
 *    `MFLEER`는 C 소스에 `F_SET` 경로가 없고(빌더·DM 도구가 세팅) 읽기만 두 곳에 있다 —
 *    `creature.c:632`(직전 무조건 `return`으로 사실상 죽은 코드)와 `dm2.c:398`(DM 플래그 표시).
 *    이 비트 겹침은 오라클의 성질이므로 그대로 이식한다.
 * ② 투명: 관찰자가 `PDINVI`(투명 감지)를 들면 무조건 통과, 아니면 몬스터의 `MINVIS`가 없어야 한다.
 */
function isCreatureTargetable(creature: CreatureInstance, observerFlags: string): boolean {
  if (creature.class >= CARETAKER && F_ISSET(creature.flags, PDMINV)) return false
  if (F_ISSET(observerFlags, PDINVI)) return true
  return !F_ISSET(creature.flags, MINVIS)
}

/**
 * `find_obj` 가시성 게이트(object.c:143-147) — 관찰자가 `PDINVI`면 무조건 후보, 아니면 `OINVIS`가 없어야 한다.
 * `OHIDDN`은 보지 않는다.
 */
function isItemTargetable(item: ItemInstance, observerFlags: string): boolean {
  return F_ISSET(observerFlags, PDINVI) || !F_ISSET(item.flags, OINVIS)
}

/**
 * 점유자 후보 자격 — 이름이 해석되고 빈 문자열이 아니면 그 이름, 아니면 `undefined`.
 * 빈 문자열은 이름이 아니다 — 접두 매칭에서 모든 질의를 흡수해 서수를 밀어낸다.
 */
function resolveOccupantName(
  resolveCharacterName: ResolveCharacterName,
  characterId: string,
): string | undefined {
  const name = resolveCharacterName(characterId)
  return name ? name : undefined
}

/**
 * 점유자 후보 자격 — `resolveOccupantName` 자격에 더해 관찰자에게 투명(`isInvisibleTo`)하지 않아야 한다.
 * 이름이 먼저다 — 이름 미해석 점유자는 flags를 읽지 않는다. 본인이거나 관찰자가 PDINVI면 판정이 점유자 flags와
 * 무관하게 "보임"이라 flags 합성을 건너뛴다. 이름·id 리졸버가 같은 함수를 쓴다.
 */
function resolveTargetableOccupantName(
  resolveCharacterName: ResolveCharacterName,
  resolveActorFlags: ResolveActorFlags,
  characterId: string,
  observer: RoomObserver,
): string | undefined {
  const name = resolveOccupantName(resolveCharacterName, characterId)
  if (name === undefined) return undefined
  if (characterId === observer.characterId || detectsInvisible(observer.flags)) return name
  const hidden = isInvisibleTo(
    resolveActorFlags(characterId),
    observer.flags,
    characterId,
    observer.characterId,
  )
  return hidden ? undefined : name
}

/**
 * 방 안 몬스터를 이름(별칭 포함)·서수로 해석한다. 게이트에 걸린 후보를 **먼저** 제외한 배열을
 * `matchTarget`에 넘긴다(선언 순서 보존 = 서수 기준).
 *
 * 순수 함수다 — `room`과 그 하위 배열·객체를 변형하지 않고 새 배열만 만든다.
 *
 * @param room 대상 방(라이브 노드)
 * @param query 사용자가 친 이름 접두(질의 전처리는 호출부 담당 — 위 경계 3건 참조)
 * @param observerFlags 관찰자 P-flag hex 스냅샷. 호출부가 `composeCharacterFlags(character, now)`로 합성해 넘긴다
 * @param ordinal 몇 번째 매치를 고를지(1-base, 오라클 `val`). 미달이면 `undefined`
 */
export const resolveRoomCreature: RoomCreatureResolver = (
  room,
  query,
  observerFlags,
  ordinal = 1,
) => {
  const targetable = room.creatures.filter((creature) =>
    isCreatureTargetable(creature, observerFlags),
  )
  return matchTarget(targetable, query, ordinal)
}

/**
 * 방 바닥 아이템을 이름(별칭 포함)·서수로 해석한다(`find_obj`, object.c:143-147). 관찰자가 PDINVI가
 * 없으면 OINVIS 아이템을 **먼저** 제외한 배열을 `matchTarget`에 넘긴다(배열 순서 보존 = 서수 기준, D11).
 *
 * 순수 함수다 — `room`과 그 하위 배열·객체를 변형하지 않고 새 배열만 만든다. 반환값은 `room.items`의
 * 원소 참조 그대로다(호출부가 `indexOf`로 제거할 수 있도록).
 *
 * @param observerFlags 관찰자 P-flag hex 스냅샷(호출부가 합성 — 크리처 리졸버와 같은 계약)
 * @param ordinal 몇 번째 매치를 고를지(1-base, 오라클 `val`). 미달이면 `undefined`
 */
export const resolveRoomItem: RoomItemResolver = (room, query, observerFlags, ordinal = 1) => {
  const candidates = room.items.filter((item) => isItemTargetable(item, observerFlags))
  return matchTarget(candidates, query, ordinal)
}

/**
 * 방 안 몬스터를 instanceId 완전 일치로 해석한다. 숨은 몬스터(`MHIDDN`)가 아니고 `resolveRoomCreature`와 같은
 * `isCreatureTargetable` 게이트를 지나야 후보다 — 걸린 개체는 id가 맞아도 `undefined`. `MHIDDN`은 관찰자가
 * `PDINVI`여도 거른다(헤더 `id 리졸버` 절).
 *
 * 순수 함수다 — 반환값은 `room.creatures`의 원소 참조 그대로다.
 */
export const resolveRoomCreatureById: RoomCreatureByIdResolver = (
  room,
  instanceId,
  observerFlags,
) =>
  room.creatures.find(
    (creature) =>
      creature.instanceId === instanceId &&
      !F_ISSET(creature.flags, MHIDDN) &&
      isCreatureTargetable(creature, observerFlags),
  )

/**
 * 방 바닥 아이템을 instanceId 완전 일치로 해석한다. 숨은 물건(`OHIDDN`)이 아니고 `resolveRoomItem`과 같은
 * `isItemTargetable` 게이트를 지나야 후보다. `OHIDDN`은 관찰자가 `PDINVI`여도 거른다(헤더 `id 리졸버` 절).
 * 방 바닥 목록만 보며 중첩 `contains`는 찾지 않는다.
 *
 * 순수 함수다 — 반환값은 `room.items`의 원소 참조 그대로다(호출부가 `indexOf`로 제거할 수 있도록).
 */
export const resolveRoomItemById: RoomItemByIdResolver = (room, instanceId, observerFlags) =>
  room.items.find(
    (item) =>
      item.instanceId === instanceId &&
      !F_ISSET(item.flags, OHIDDN) &&
      isItemTargetable(item, observerFlags),
  )

/**
 * 방 점유자(플레이어) 리졸버를 만든다 — 주입된 이름 리졸버로 표시 이름을 얻어 후보를 세우고
 * `matchTarget`에 위임한다. 매치된 후보에서 characterId를 꺼내 돌려준다.
 *
 * 이름이 해석되지 않는(미접속·빈 문자열) 점유자와 관찰자에게 투명한 점유자는 후보에서 빠지며 서수 슬롯도
 * 소모하지 않는다(`find_crt`의 게이트가 `match++` 앞이다). 은신(PHIDDN)은 거르지 않는다(헤더 경계 1).
 * 후보는 `name`만 갖는다(`keys` 미보유) — 오라클 `EQUAL`은 `first_ply`에도 `key[]`를 검사하나 플레이어
 * 세이브의 key는 실무상 비어 있어 `characterSchema`에 별칭 필드를 두지 않는다(**의도된 divergence**).
 * `matchTarget`은 `keys` 미보유 후보를 `name` 단독으로 검사한다.
 *
 * 서수 기준은 `room.occupants`(Set)를 `orderOccupants`로 **이름 순서로 읽은** 순서다(이름이 unique라
 * `first_ply` 정렬 삽입과 같다) — 모듈 헤더의 "서수 기준 순서" 절 참조.
 *
 * @param resolveCharacterName 연결 계층이 1회 생성해 공유하는 이름 리졸버(liveWorldWiring 불변식 #3)
 * @param resolveActorFlags 점유자 합성 P-flag 리졸버(방 표시 생산자와 같은 wiring 인스턴스)
 */
export function createRoomPlayerResolver(
  resolveCharacterName: ResolveCharacterName,
  resolveActorFlags: ResolveActorFlags,
): RoomPlayerResolver {
  return (room, query, observer, ordinal = 1) => {
    const candidates = orderOccupants(room.occupants, (characterId) =>
      resolveTargetableOccupantName(resolveCharacterName, resolveActorFlags, characterId, observer),
    )
    return matchTarget(candidates, query, ordinal)?.characterId
  }
}

/**
 * 방 점유자(플레이어) id 리졸버를 만든다 — `room.occupants`에 있고 `createRoomPlayerResolver`와 같은
 * 후보 자격(이름이 해석되고 빈 문자열이 아니며 관찰자에게 투명하지 않음)을 갖춘 characterId만 그대로 돌려준다.
 * 접두 매칭은 없다.
 *
 * @param resolveCharacterName 연결 계층이 1회 생성해 공유하는 이름 리졸버(liveWorldWiring 불변식 #3)
 * @param resolveActorFlags 점유자 합성 P-flag 리졸버(이름 리졸버와 같은 인스턴스를 받는다)
 */
export function createRoomPlayerByIdResolver(
  resolveCharacterName: ResolveCharacterName,
  resolveActorFlags: ResolveActorFlags,
): RoomPlayerByIdResolver {
  return (room, characterId, observer) => {
    if (!room.occupants.has(characterId)) return undefined
    return resolveTargetableOccupantName(
      resolveCharacterName,
      resolveActorFlags,
      characterId,
      observer,
    ) === undefined
      ? undefined
      : characterId
  }
}
