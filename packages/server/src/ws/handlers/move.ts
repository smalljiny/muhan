import { StatIndex, type ClientCommand, type ServerEvent } from 'shared'
import type { CommandHandler } from '../router.js'
import type { ActorContext } from '../actorContext.js'
import type { LiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import {
  tryMove,
  type TryMoveActor,
  type TryMoveBaseDeps,
  type TryMoveDeps,
} from '../../world/tryMove.js'
import type { CombatRegistry } from '../../combat/combatRegistry.js'
import type { EntryLogger } from '../../world/liveCharacterEntry.js'
import type { PlayerDeathNoticeDeps } from '../playerDeathNotice.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { carryState } from '../../items/carryState.js'
import type { MarkCharacterDirty } from '../../world/markCharacterDirty.js'
import { projectRoomView } from '../../world/roomView.js'
import type { ResolveActorFlags } from '../../world/occupantVisibility.js'
import { makeErrorEvent } from '../serverEvent.js'

/**
 * move 핸들러 의존성 seam(전역 금지 — 인자 주입).
 *
 * `liveRegistry`는 방 위치 단일 출처(`character.currentRoom`, D-A1)를 조회할 라이브 레지스트리로,
 * 핸들러가 소비하는 유일한 메서드 `get`만 요구한다(최소 인터페이스). `tryMoveDeps`는 통합 이동 경로가
 * 소비하는 방 그래프·게임시각·방송·훅·rng seam이다(tryMove가 담당·전달, 핸들러는 그대로 위임).
 * `markCharacterDirty`는 write-behind 영속화 seam으로, characters 스냅샷을 전체 Character 문서로
 * 통일하는 타입 좁힌 헬퍼다(부분 스냅샷은 타입 에러 — markCharacterDirty.ts 참조).
 * `resolveCharacterName`은 도착 방 점유자 characterId를 표시 이름으로 바꾸는 seam으로, 진입 경로
 * (`LiveWorldBinding.resolveCharacterName`)와 **같은 인스턴스**를 공유한다(liveWorldWiring 불변식 #3).
 * `now`는 현재 절대 틱 시계로, 이동 게이트(침묵 PSILNC·비행 PFLYSP·경비 PINVIS)가 읽는 P-flag를
 * `composeCharacterFlags(character, now)`로 합성하는 기준 시각이다(번들 시계와 같은 인스턴스).
 */
export interface MoveHandlerDeps {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get'>
  readonly tryMoveDeps: TryMoveDeps
  readonly markCharacterDirty: MarkCharacterDirty
  readonly resolveCharacterName: (characterId: string) => string | undefined
  /** 도착 방 뷰의 점유자 은신·투명 판정용 캐릭터 flags 리졸버(PHIDDN·PINVIS·관찰자 PDINVI) — 이동자 기준으로 숨은 다른 점유자를 뺀다(#247). */
  readonly resolveActorFlags: ResolveActorFlags
  readonly now: () => number
  /** 등반 낙상 응답·사망 통지 의존(Story 8이 소비). 조립은 `ws/moveWiring.ts` `createMoveDeps`가 맡는다. */
  readonly fall: MoveFallDeps
}

/**
 * 이동 핸들러의 낙상 의존 — 사망 통지 헬퍼(`notifyPlayerDeath`)에 그대로 넘길 수 있는 모양에 전투상태 조회와
 * logger를 더한다. 레지스트리·사망 seam·송신기·logger는 공격 의존과, 방 해석·부활 리졸버·presence 방송기는
 * 기본 이동 묶음과 **같은 인스턴스**다(계획 P1, 불변식 #3).
 *
 * - `liveRegistry`: 사망 통지가 부활 문서를 재조회한다(`get`). `register`는 낙상 피해 반영과 같은 참조라 싣는다.
 * - `combatRegistry`: 이동 시각 hp 기준인 전투상태 조회.
 * - `logger`: 낙상·사망 통지 단계 실패 로그.
 */
export interface MoveFallDeps extends PlayerDeathNoticeDeps {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get' | 'register'>
  readonly combatRegistry: Pick<CombatRegistry, 'get'>
  readonly logger: Pick<EntryLogger, 'error'>
}

/**
 * 낙상 의존을 뺀 기본 이동 묶음 — 라이브 조립(`liveWorldWiring`)이 만들고 도망·아이템 사용·정보 조립이 그대로
 * 받는다. 이동 명령만 `createMoveDeps`로 `fall`과 `tryMoveDeps`의 낙상 필드를 채운다(계획 P2).
 */
export type MoveBaseDeps = Omit<MoveHandlerDeps, 'fall' | 'tryMoveDeps'> & {
  readonly tryMoveDeps: TryMoveBaseDeps
}

/**
 * `world:move{direction, id?}` 명령을 실 이동으로 연결하는 핸들러 팩토리.
 *
 * 방 위치 단일 출처는 `LiveCharacter.character.currentRoom`이다(D-A1) — 핸들러는 currentRoom을
 * 오직 registry 엔트리에서 읽고, actor(accountId/characterId만 보유, 방 필드 없음)에서 읽지 않는다(D2).
 * 방향 별칭·단축키 해석은 클라이언트 책임이라(D-B) 서버는 해석된 최종 `direction` 문자열만 받아
 * mode를 `directional`로 고정한다(flee/sneak/named를 노출하지 않는다).
 *
 * 이동 게이트가 읽는 값: 라이브 문서의 level·class·성별(`gender`, 미설정은 남성 아님)·`stats[dexterity]`,
 * `deps.now()` 시각으로 1회 합성한 P-flag(침묵·비행·경비), 라이브 인벤토리 `carryState(live, flags).weightCarried`
 * 소지 무게(무소지 게이트, 오라클 `weight_ply`), 패거리 번호 `family?.id ?? 0`(패거리 전용 게이트)이다.
 *
 * 점유자 재배치·leave/join 방송·leave/enter 훅은 `tryMove`가 담당한다(`relocateOccupant`, tryMove.ts:200-213) —
 * 핸들러는 occupants Set을 건드리지 않고, 성공 시 `live.character.currentRoom`만 in-place 갱신
 * (immutability 규칙의 승인된 라이브 carve-out)한 뒤 **그 갱신 이후에** 라이브 캐릭터를
 * markCharacterDirty에 흘린다(순서가 뒤집히면 출발 방이 스냅샷에 실린다).
 * tryMove는 거부 시 재배치·이동 방송 전에 bail한다 — 출발 측 거부(tryMove.ts:258)는 은신 단계 앞이라 아무것도
 * 바꾸지 않고, 목적지 측 거부(tryMove.ts:265)는 은신 단계 뒤라 은신을 잃었으면 해제 헬퍼가 이미 라이브 엔트리
 * 교체·마킹·`revealed` 방송을 마친 상태다. 어느 쪽이든 거부 경로에서 핸들러 자신은 live·markCharacterDirty를
 * 건드리지 않는다.
 *
 * 은신 유지 단계(#247 G2·D9): tryMove가 출발 측·목적지 측 게이트 사이에서 굴리고, 은신을 잃으면 해제 헬퍼가
 * 라이브 엔트리를 **새 객체로 교체**한다. 그래서 성공 경로는 tryMove 뒤 레지스트리에서 엔트리를 다시 읽어
 * currentRoom을 대입·마킹한다 — 해제 전 엔트리에 쓰면 hidden이 되살아난 문서가 마킹된다. 굴림 실패
 * (`lost-roll`)면 본인에게 `world:stealthFailed`를 이동 결과·거부보다 **먼저** 보낸다(원본도 실패 문구 뒤
 * 이동한다). 자격 없는 해제(`lost-ineligible`)는 원본에 문구가 없어 알리지 않는다.
 *
 * 반환:
 *   - 성공 → `world:room{roomId, name, longDesc, exits, occupants, items, creatures}`(상태 이벤트,
 *     correlationId 없음). 페이로드는 `projectRoomView`가 도착 방에서 변환하며, 진입 경로
 *     (`enterCommand` → `buildRoomSummary`)와 같은 변환을 공유해 두 경로가 분기하지 않는다.
 *   - 거부 → `error{rule_rejected, message}`(게임 규칙 거부, id 있으면 correlationId 반향 — D-D).
 *   - 라이브 미등록 actor(registry에 엔트리 없음) → `error{internal}`(연결 격리). 방이 그래프에서
 *     미해석인 경우는 이 경로가 아니라 tryMove가 `NO_EXIT`→`rule_rejected`로 처리한다.
 */
export function createMoveHandler(deps: MoveHandlerDeps): CommandHandler {
  return (
    command: ClientCommand,
    actor: ActorContext,
  ): ServerEvent | readonly ServerEvent[] | undefined => {
    // (1) defensive narrow — router는 world:move type에만 이 핸들러를 연결하므로 false 갈래는
    //     구조적으로 도달 불가한 방어선이다.
    if (command.type !== 'world:move') return undefined

    // (2) 방 위치 단일 출처 조회. 라이브 미등록 actor는 이동 불가 — internal로 격리한다.
    const live = deps.liveRegistry.get(actor.characterId)
    if (live === undefined) {
      return makeErrorEvent('internal', '캐릭터 라이브 상태를 찾을 수 없습니다', command.id)
    }

    // (3) currentRoom은 오직 registry 엔트리에서 얻는다(D2 — actor에는 방 필드가 없다).
    //     이동 게이트(전투·경비·레벨·성별·무소지)가 읽는 level·class·flags·gender도 라이브 문서에서 싣는다.
    //     flags는 deps.now() 시각으로 1회 합성한다(침묵 PSILNC·비행 PFLYSP·경비 PINVIS). 소지 무게는 라이브
    //     인벤토리의 carryState(착용품 포함, 오라클 weight_ply)에서 얻는다(무소지 게이트). 성별 미설정은 그대로
    //     undefined로 넘겨 남성이 아니게 한다(성별 게이트).
    const flags = composeCharacterFlags(live.character, deps.now())
    const moveActor: TryMoveActor = {
      characterId: actor.characterId,
      currentRoomId: live.character.currentRoom,
      level: live.character.level,
      class: live.character.class,
      flags,
      dexterity: live.character.stats[StatIndex.dexterity],
      gender: live.character.gender,
      carriedWeight: carryState(live, flags).weightCarried,
      familyId: live.character.family?.id ?? 0,
    }

    // (4) 통합 이동 — mode는 directional 고정(D-B). tryMove가 점유자 재배치·방송·훅을 담당한다.
    const result = tryMove(deps.tryMoveDeps, moveActor, command.direction, 'directional')

    // 굴림 실패 알림 — 이동 결과·거부보다 먼저 간다(스펙 §3.2).
    const stealthFailed: readonly ServerEvent[] =
      result.stealth === 'lost-roll' ? [{ type: 'world:stealthFailed' }] : []

    // (5) 거부 — 게임 규칙 거부(D-D). tryMove가 재배치 전 bail하므로 currentRoom은 불변이다. 목적지 측 거부
    //     전에 은신 단계가 해제했다면 그 해제(헬퍼의 등록·마킹)는 남는다(D9).
    if (!result.ok) {
      const rejected = makeErrorEvent('rule_rejected', result.reason, command.id)
      return stealthFailed.length === 0 ? rejected : [...stealthFailed, rejected]
    }

    // (6) 성공 — 해제가 엔트리를 교체했을 수 있으니 다시 읽고, 방 위치를 도착 방으로 갱신(D-A1 라이브
    //     carve-out)한 뒤 그 시점 문서를 write-behind. 갱신이 마킹보다 반드시 먼저다 — 순서가 뒤집히면
    //     출발 방이 스냅샷에 실린다.
    const current = deps.liveRegistry.get(actor.characterId) ?? live
    current.character.currentRoom = result.arrivedRoom.roomId
    deps.markCharacterDirty(actor.characterId, current.character)
    // 필드를 손으로 열거하지 않고 진입 경로와 같은 변환(projectRoomView)을 스프레드한다 — 두 생산자가
    // 같은 방에 대해 같은 페이로드를 내야 한다(가시성 필터 포함).
    const room: ServerEvent = {
      type: 'world:room',
      ...projectRoomView(result.arrivedRoom, deps.resolveCharacterName, {
        observerId: actor.characterId,
        resolveActorFlags: deps.resolveActorFlags,
      }),
    }
    return stealthFailed.length === 0 ? room : [...stealthFailed, room]
  }
}
