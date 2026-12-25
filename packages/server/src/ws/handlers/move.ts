import { StatIndex, effectiveStatsAt, type ClientCommand, type ServerEvent } from 'shared'
import type { CommandHandler } from '../commandHandler.js'
import type { ActorContext } from '../actorContext.js'
import type { LiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import {
  findMoveExit,
  tryMove,
  type TryMoveActor,
  type TryMoveResult,
  type TryMoveBaseDeps,
  type TryMoveDeps,
} from '../../world/tryMove.js'
import type { CombatRegistry } from '../../combat/combatRegistry.js'
import type { PlayerCombatState } from '../../combat/playerState.js'
import { fallResistance, isClimbRollRequired, type ClimbOutcome } from '../../world/climb.js'
import type { EntryLogger } from '../../world/entryLogger.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { notifyPlayerDeath, type PlayerDeathNoticeDeps } from '../playerDeathNotice.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { safeLogError, type SafeLogError } from '../isolate.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { clearPrepareOnArrival } from '../../character/trapPrepare.js'
import { carryState } from '../../items/carryState.js'
import type { MarkCharacterDirty } from '../../world/markCharacterDirty.js'
import type { HouseDirectory } from '../../house/houseDirectory.js'
import { projectRoomView, type RoomViewSources } from '../../world/roomView.js'
import { makeErrorEvent } from '../serverEvent.js'

/**
 * move 핸들러 의존성 seam(전역 금지 — 인자 주입).
 *
 * `liveRegistry`는 방 위치 단일 출처(`character.currentRoom`, D-A1)를 조회할 라이브 레지스트리로,
 * 핸들러가 소비하는 `get`과 도착 방 경계 해제(D8) 문서를 등록하는 `register`만 요구한다(최소 인터페이스).
 * `tryMoveDeps`는 통합 이동 경로가 소비하는 방 그래프·게임시각·방송·훅·rng seam이다(tryMove가 담당·전달, 핸들러는 그대로 위임).
 * `markCharacterDirty`는 write-behind 영속화 seam으로, characters 스냅샷을 전체 Character 문서로
 * 통일하는 타입 좁힌 헬퍼다(부분 스냅샷은 타입 에러 — markCharacterDirty.ts 참조).
 * `resolveCharacterName`은 도착 방 점유자 characterId를 표시 이름으로 바꾸는 seam으로, 진입 경로
 * (`LiveWorldBinding.resolveCharacterName`)와 **같은 인스턴스**를 공유한다(liveWorldWiring 불변식 #3).
 * `now`는 현재 절대 틱 시계로, 이동 게이트(침묵 PSILNC·비행 PFLYSP·경비 PINVIS)가 읽는 P-flag를
 * `composeCharacterFlags(character, now)`로 합성하는 기준 시각이다(번들 시계와 같은 인스턴스).
 */
export interface MoveHandlerDeps extends RoomViewSources {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get' | 'register'>
  readonly tryMoveDeps: TryMoveDeps
  readonly markCharacterDirty: MarkCharacterDirty
  readonly now: () => number
  /** 결혼(사유지) 게이트가 보는 집 번호와 초대 명단. 없으면 번호 0과 빈 명단으로 본다. */
  readonly houseDirectory?: HouseLookup
  /** 등반 낙상 응답·사망 통지 의존. 조립은 `ws/moveWiring.ts` `createMoveDeps`가 맡는다. */
  readonly fall: MoveFallDeps
}

/** 이동자의 집 번호와 초대 여부를 읽는 창구. */
type HouseLookup = Pick<HouseDirectory, 'houseIdOf' | 'isInvited'>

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
 * 이동 게이트가 읽는 값: 라이브 문서의 level·class·성별(`gender`, 미설정은 남성 아님)·유효 민첩(`effectiveStatsAt`),
 * `deps.now()` 시각으로 1회 합성한 P-flag(침묵·비행·경비), 라이브 인벤토리 `carryState(live, flags).weightCarried`
 * 소지 무게(무소지 게이트, 오라클 `weight_ply`), 패거리 번호 `family?.id ?? 0`(패거리 전용 게이트),
 * `houseDirectory`의 집 번호와 초대 명단(결혼 게이트)이다.
 *
 * 점유자 재배치·leave/join 방송·leave/enter 훅은 `tryMove`가 담당한다(`relocateOccupant`) —
 * 핸들러는 occupants Set을 건드리지 않고, 성공 시 `live.character.currentRoom`만 in-place 갱신
 * (immutability 규칙의 승인된 라이브 carve-out)한 뒤 **그 갱신 이후에** 라이브 캐릭터를
 * markCharacterDirty에 흘린다(순서가 뒤집히면 출발 방이 스냅샷에 실린다).
 * tryMove는 거부 시 재배치·이동 방송 전에 bail한다 — 출발 측 거부(tryMove 단계 (4))는 은신 단계 앞이라 아무것도
 * 바꾸지 않고, 목적지 측 거부(tryMove 단계 (6))는 은신 단계 뒤라 은신을 잃었으면 해제 헬퍼가 이미 라이브 엔트리
 * 교체·마킹·`revealed` 방송을 마친 상태다. 어느 쪽이든 거부 경로에서 핸들러 자신은 live·markCharacterDirty를
 * 건드리지 않는다.
 *
 * 은신 유지 단계(#247 G2·D9): tryMove가 출발 측·목적지 측 게이트 사이에서 굴리고, 은신을 잃으면 해제 헬퍼가
 * 라이브 엔트리를 **새 객체로 교체**한다. 그래서 성공 경로는 tryMove 뒤 레지스트리에서 엔트리를 다시 읽어
 * currentRoom을 대입·마킹한다 — 해제 전 엔트리에 쓰면 hidden이 되살아난 문서가 마킹된다. 굴림 실패
 * (`lost-roll`)면 본인에게 `world:stealthFailed`를 이동 결과·거부보다 **먼저** 보낸다(원본도 실패 문구 뒤
 * 이동한다). 자격 없는 해제(`lost-ineligible`)는 원본에 문구가 없어 알리지 않는다.
 *
 * 등반 낙상 단계(13, 스펙 §3.1·D10·D11): 낙상 판정 hp는 세션 중 hp 권위인 전투상태 `hpCurrent`다. 전투상태가 없으면
 * (불변식 위반) 등반 판정이 걸리는 출구로 가는 이동만 `error{internal}`로 격리하고, 그 밖의 이동은 라이브 문서 hp로
 * 진행한다 — 그 hp는 등반 단계가 발동하지 않아 읽히지 않는다(계획 P3). 상태를 새로 만들지 않는다. 낙상 피해 반영
 * (전투상태 감소·라이브 되쓰기·마킹·관찰자 통지)은 tryMove가 부르는 `applyFall`이 맡고, 핸들러는 응답만 만든다.
 *
 * 반환:
 *   - 성공 → `world:room{roomId, name, longDesc, exits, occupants, items, creatures}`(상태 이벤트,
 *     correlationId 없음). 페이로드는 `projectRoomView`가 도착 방에서 변환하며, 진입 경로
 *     (`enterCommand` → `buildRoomSummary`)와 같은 변환을 공유해 두 경로가 분기하지 않는다.
 *   - 거부 → `error{rule_rejected, message}`(게임 규칙 거부, id 있으면 correlationId 반향 — D-D).
 *   - 낙상 부상 → 위 응답 앞에 `[world:fell{hurt}, character:stats]`를 붙인다(되쓰기 뒤 재조회한 문서). XCLIMB 부상은
 *     그 둘로 끝난다(error 없음, D3). 순서: `world:fell` → `character:stats` → (`world:stealthFailed`) → `world:room`·`error`.
 *   - 낙상 사망 → `world:fell{died}`를 먼저 push하고 사망 통지 헬퍼(사망 seam → 부활 알림 → death 스냅샷 → 사망한 방
 *     `world:room` → stats)를 실행한 뒤 아무것도 반환하지 않는다(D10 — 반환 이벤트는 push보다 늦게 나간다).
 *   - 라이브 미등록 actor(registry에 엔트리 없음) → `error{internal}`(연결 격리). 방이 그래프에서
 *     미해석인 경우는 이 경로가 아니라 tryMove가 `NO_EXIT`→`rule_rejected`로 처리한다.
 */
export function createMoveHandler(deps: MoveHandlerDeps): CommandHandler {
  const logError = safeLogError(deps.fall.logger)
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
    //     flags는 이동 시각으로 1회 합성한다(침묵 PSILNC·비행 PFLYSP·경비 PINVIS·부양 PLEVIT). 소지 무게는 라이브
    //     인벤토리의 carryState(착용품 포함, 오라클 weight_ply)에서 얻는다(무소지 게이트). 성별 미설정은 그대로
    //     undefined로 넘겨 남성이 아니게 한다(성별 게이트).
    const now = deps.now()
    const flags = composeCharacterFlags(live.character, now)

    // (3b) 낙상 판정 hp — 전투상태 우선, 없으면 등반 출구만 격리한다(P3).
    const state = deps.fall.combatRegistry.get(actor.characterId)
    const isolated = isolateMissingCombatState(deps, logError, {
      command,
      characterId: actor.characterId,
      live,
      flags,
      state,
    })
    if (isolated !== undefined) return isolated
    const moveActor = buildMoveActor(deps, actor.characterId, live, flags, state, now)

    // (4) 통합 이동 — mode는 directional 고정(D-B). tryMove가 점유자 재배치·방송·훅·낙상 반영을 담당한다.
    const result = tryMove(deps.tryMoveDeps, moveActor, command.direction, 'directional')

    // (4b) 낙상 사망 — 본인 world:fell을 먼저 push하고 사망 통지를 실행한다. 반환 이벤트는 없다(D10).
    //      사망은 등반 단계가 발동해야 일어나고 발동은 전투상태가 있을 때만 하므로(위 가드) state는 항상 있다.
    if (result.fall.kind === 'died') {
      if (state !== undefined) {
        notifyFallDeath(deps, logError, { characterId: actor.characterId, live, state, now })
      }
      return undefined
    }
    return moveResponse(deps, {
      commandId: command.id,
      characterId: actor.characterId,
      live,
      result,
      now,
    })
  }
}

/**
 * 전투상태가 없을 때의 격리 — 등반 판정이 걸리는 출구면 `error{internal}`을 돌려준다(상태를 새로 만들지 않는다).
 * 그 밖의 이동은 undefined를 돌려 진행한다.
 */
function isolateMissingCombatState(
  deps: MoveHandlerDeps,
  logError: SafeLogError,
  target: {
    readonly command: Extract<ClientCommand, { type: 'world:move' }>
    readonly characterId: string
    readonly live: LiveCharacter
    readonly flags: string
    readonly state: PlayerCombatState | undefined
  },
): ServerEvent | undefined {
  const { command, characterId, live, flags, state } = target
  if (state !== undefined || !requiresClimbRoll(deps.tryMoveDeps, live, flags, command.direction)) {
    return undefined
  }
  logError({ characterId }, 'move: 전투상태 없음 — 등반 출구 이동을 격리한다')
  return makeErrorEvent('internal', '캐릭터 전투 상태를 찾을 수 없습니다', command.id)
}

/**
 * 이동자 조립 — hp는 전투상태 우선, 낙상 저항은 등반 단계가 발동할 때만 계산하는 지연 값이다. 민첩은 `now`
 * 시각의 유효 민첩(`effectiveStatsAt`, 활성 자기 강화 기술 가산 포함)이다. 초대는 라이브 이름으로 묻는다.
 * `go` 핸들러도 쓴다.
 */
export function buildMoveActor(
  { houseDirectory }: Pick<MoveHandlerDeps, 'houseDirectory'>,
  characterId: string,
  live: LiveCharacter,
  flags: string,
  state: PlayerCombatState | undefined,
  now: number,
): TryMoveActor {
  const dexterity = effectiveStatsAt(live.character, now)[StatIndex.dexterity]
  return {
    characterId,
    currentRoomId: live.character.currentRoom,
    level: live.character.level,
    class: live.character.class,
    flags,
    dexterity,
    gender: live.character.gender,
    carriedWeight: carryState(live, flags).weightCarried,
    familyId: live.character.family?.id ?? 0,
    houseId: houseDirectory?.houseIdOf(characterId) ?? 0,
    isInvitedTo: (houseId) => houseDirectory?.isInvited(houseId, live.character.name) ?? false,
    hpCurrent: state?.hpCurrent ?? live.character.hpCurrent,
    fallResistance: () => fallResistance(dexterity, live.inventory),
  }
}

/**
 * 사망이 아닌 이동 결과의 응답 조립 — 낙상 부상 이벤트·은신 실패·거부·성공(도착 방 갱신·마킹·`world:room`)을
 * 정해진 순서로 만든다. `go` 핸들러도 쓰므로 명령은 상관 id(`commandId`)만 받는다.
 */
export function moveResponse(
  deps: MoveHandlerDeps,
  ctx: {
    readonly commandId: string | undefined
    readonly characterId: string
    readonly live: LiveCharacter
    readonly result: TryMoveResult
    readonly now: number
  },
): ServerEvent | readonly ServerEvent[] {
  const { commandId, characterId, live, result, now } = ctx
  // 낙상 부상 응답 — applyFall이 되쓴 문서를 다시 읽어 stats를 만든다. XCLIMB 부상은 여기서 끝난다(D3).
  const fell = fallEvents(deps, characterId, result.fall, now)
  if (!result.ok && result.kind === 'fell') return respond(fell)

  // 굴림 실패 알림 — 이동 결과·거부보다 먼저 간다(스펙 §3.2).
  const stealthFailed: readonly ServerEvent[] =
    result.stealth === 'lost-roll' ? [{ type: 'world:stealthFailed' }] : []

  // (5) 거부 — 게임 규칙 거부(D-D). tryMove가 재배치 전 bail하므로 currentRoom은 불변이다. 목적지 측 거부
  //     전에 등반 단계가 피해를 반영했거나 은신 단계가 해제했다면 그 결과(헬퍼의 등록·마킹)는 남는다(D9).
  if (!result.ok) {
    const rejected = makeErrorEvent('rule_rejected', result.reason, commandId)
    return respond([...fell, ...stealthFailed, rejected])
  }

  // (6) 성공 — 낙상 반영·해제가 엔트리를 교체했을 수 있으니 다시 읽고, 방 위치를 도착 방으로 갱신(D-A1 라이브
  //     carve-out)한 뒤 그 시점 문서를 write-behind. 갱신이 마킹보다 반드시 먼저다 — 순서가 뒤집히면
  //     출발 방이 스냅샷에 실린다. 도착 방 함정 번호가 0·1~7이면 경계를 끈 새 문서를 등록한다(D8 — 원본
  //     check_traps의 PPREPA 해제). 바뀌지 않으면 같은 참조라 등록하지 않는다. 마킹은 어느 쪽이든 1회다.
  const current = deps.liveRegistry.get(characterId) ?? live
  current.character.currentRoom = result.arrivedRoom.roomId
  const arrived = clearPrepareOnArrival(current.character, result.arrivedRoom)
  if (arrived !== current.character) deps.liveRegistry.register({ ...current, character: arrived })
  deps.markCharacterDirty(characterId, arrived)
  // 필드를 손으로 열거하지 않고 진입 경로와 같은 변환(projectRoomView)을 스프레드한다 — 두 생산자가
  // 같은 방에 대해 같은 페이로드를 내야 한다(가시성 필터 포함).
  const room: ServerEvent = {
    type: 'world:room',
    ...projectRoomView(result.arrivedRoom, deps, characterId),
  }
  return respond([...fell, ...stealthFailed, room])
}

/** 이벤트가 하나면 단건으로, 여럿이면 배열로 돌려준다(기존 단건 응답 형태 유지). */
function respond(events: readonly ServerEvent[]): ServerEvent | readonly ServerEvent[] {
  return events.length === 1 && events[0] !== undefined ? events[0] : events
}

/**
 * 전투상태가 없을 때의 가드 — 출발 방에서 tryMove와 같은 탐색(`findMoveExit`)으로 출구를 해석해 등반 판정이
 * 걸리는지 본다(계획 P3). 방·출구를 못 찾으면 false다 — tryMove가 `NO_EXIT`로 거부한다.
 */
function requiresClimbRoll(
  tryMoveDeps: TryMoveDeps,
  live: LiveCharacter,
  flags: string,
  direction: string,
): boolean {
  const sourceRoom = tryMoveDeps.resolveRoom(live.character.currentRoom)
  const exit = sourceRoom === undefined ? undefined : findMoveExit(sourceRoom, direction)
  return exit !== undefined && isClimbRollRequired(exit, flags)
}

/** 낙상 부상 응답 `[world:fell{hurt}, character:stats]` — stats는 applyFall 되쓰기 뒤 재조회한 문서로 만든다. */
function fallEvents(
  deps: MoveHandlerDeps,
  characterId: string,
  fall: ClimbOutcome,
  now: number,
): readonly ServerEvent[] {
  if (fall.kind !== 'hurt') return []
  const written = deps.liveRegistry.get(characterId)
  const fell: ServerEvent = { type: 'world:fell', outcome: { kind: 'hurt', damage: fall.damage } }
  if (written === undefined) return [fell]
  return [fell, characterStatsEvent(written.character, now)]
}

/**
 * 낙상 사망 통지(D10) — ① 본인 `world:fell{died}` push → ②~⑥ 사망 통지 헬퍼(health-pulse와 공유). 출발 방은 라이브
 * 문서의 이동 전 방이다(tryMove가 멈춰 재배치하지 않았다). 사망은 등반 단계가 발동해야 일어나고, 발동은 전투상태가
 * 있을 때만 하므로 호출부가 state를 좁혀 넘긴다. 방이 없으면 조립 오류로 보고 로그만 남긴다.
 */
export function notifyFallDeath(
  deps: MoveHandlerDeps,
  logError: SafeLogError,
  target: {
    readonly characterId: string
    readonly live: LiveCharacter
    readonly state: PlayerCombatState
    readonly now: number
  },
): void {
  const { characterId, live, state, now } = target
  deps.fall.sendToCharacter(characterId, { type: 'world:fell', outcome: { kind: 'died' } })
  const room = deps.tryMoveDeps.resolveRoom(live.character.currentRoom)
  if (room === undefined) {
    logError({ characterId }, 'move-fall: 출발 방 없음 — 사망 처리를 건너뛴다')
    return
  }
  notifyPlayerDeath(deps.fall, { characterId, state, room, now }, logError, 'move-fall')
}
