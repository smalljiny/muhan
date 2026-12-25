import {
  StatIndex,
  effectiveStatsAt,
  type Character,
  type ClientCommand,
  type ExitEdge,
  type RoomNode,
  type ServerEvent,
} from 'shared'
import type { CommandHandler } from '../commandHandler.js'
import type { ActorContext } from '../actorContext.js'
import type { LiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../../world/markCharacterDirty.js'
import { relocateOccupant, type TryMoveBaseDeps } from '../../world/tryMove.js'
import { checkFleeArrival, selectFleeExit } from '../../world/flee.js'
import { recordTrack } from '../../world/searchTrack.js'
import { projectRoomView, type RoomViewSources } from '../../world/roomView.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { clearPrepareOnArrival } from '../../character/trapPrepare.js'
import { carryState } from '../../items/carryState.js'
import type { CombatRegistry } from '../../combat/combatRegistry.js'
import type { CombatRng } from '../../combat/dice.js'
import { paladinFleePenalty } from '../../combat/flee.js'
import { syncProficiency } from '../../combat/proficiencySync.js'
import { applyVitals } from '../../combat/applyVitals.js'
import { lowerProficiency } from '../../progression/proficiencyLoss.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { makeErrorEvent } from '../serverEvent.js'
import type { ReleaseStealth } from '../stealthRelease.js'

/**
 * flee 핸들러 의존성 seam(전역 금지 — 인자 주입). 조립은 `ws/fleeWiring.ts` `createFleeDeps`가 맡고,
 * 모든 필드가 이동·공격 의존의 **같은 인스턴스**다(liveWorldWiring 불변식 #3, P11).
 *
 * - `liveRegistry`: 라이브 캐릭터 단일 출처. 반영은 새 문서를 `register`한다(P13).
 * - `combatRegistry`: 라이브 전투상태(hp·mp). 등록돼 있으면 되쓰기 문서에 `applyVitals`로 얹는다(P12).
 * - `tryMoveDeps`: 방 해석·게임시각·leave/join 방송·leave/enter 훅. 게이트 검사(`evaluateDepartureGates`·
 *   `evaluateDestinationGates`)와 이동 은신 유지 단계는 타지 않고 재배치(`relocateOccupant`)만 공유한다.
 * - `rng`: 출구별 굴림 `rng(1,100)`. 공격과 같은 `CombatRng` 인스턴스다.
 * - `now`: flags 합성 기준 단조 틱.
 * - `markCharacterDirty`: write-behind 영속화. 핸들러는 성공·손실 경로에서 정확히 1회 부른다(숨어 있었으면
 *   해제 헬퍼가 그와 별도로 해제 문서를 1회 마킹한다).
 * - `RoomViewSources`(확장): 도착 방 `world:room` 투영 입력 — 이름·flags·시야 특성 리졸버와 게임 시각(진입
 *   경로와 같은 인스턴스, #247·#3).
 * - `releaseStealth`: 은신 해제 헬퍼(#247) — 출구가 정해진 뒤 도망자의 은신을 푼다(공격과 같은 참조, #3).
 */
export interface FleeHandlerDeps extends RoomViewSources {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get' | 'register'>
  readonly combatRegistry: Pick<CombatRegistry, 'get'>
  readonly tryMoveDeps: TryMoveBaseDeps
  readonly rng: CombatRng
  readonly now: () => number
  readonly markCharacterDirty: MarkCharacterDirty
  readonly releaseStealth: ReleaseStealth
}

type FleeEvent = Extract<ServerEvent, { type: 'combat:flee' }>
type FleeOutcome = FleeEvent['outcome']

const NOT_FIGHTING = '누구에게서 도망가시려구요?'
const LIVE_MISSING = '캐릭터 라이브 상태를 찾을 수 없습니다'
const ROOM_MISSING = '현재 방을 찾을 수 없습니다'

function fleeEvent(outcome: FleeOutcome, expLost: number): FleeEvent {
  return { type: 'combat:flee', outcome, expLost }
}

/** 문서에 반영할 변경 — 잃은 경험치와(도망 성공이면) 도착 방 번호·도착 방(경계 해제 판정, D8). */
interface FleeChange {
  readonly expLost: number
  readonly currentRoom?: number
  readonly arrivedRoom?: RoomNode
}

/**
 * 라이브 엔트리를 **다시 읽어** 변경을 반영한 새 문서를 등록·마킹한다(P12·P13). 재배치 훅(onRoomEntered 등)이
 * 엔트리를 교체했을 수 있으므로 시작 시점 참조를 쓰지 않는다(attack 핸들러 되쓰기 선례). 전투상태가 등록돼
 * 있으면 hp·mp를 얹는다 — 도망은 항상 전투 중이라, 얹지 않으면 flush 스냅샷·stats가 전투 전 HP로 되돌아간다.
 * 도착 방(`arrivedRoom`)이 있으면 같은 문서에서 그 방 함정 번호로 경계를 끈다(D8) — register·마킹 횟수는 그대로다.
 * 실제로 뺀 경험치만큼 숙련도 줄인다(`lower_prof`). 전투상태를 다시 조립하지 않으므로, 숙련이 바뀌었으면 등록 뒤
 * 같은 객체에 새 환산값과 영역을 대입한다.
 * 재조회 실패면 undefined(조립 오류, 호출자가 internal로 격리)다.
 */
function persistChange(
  deps: FleeHandlerDeps,
  characterId: string,
  change: FleeChange,
): Character | undefined {
  const relive = deps.liveRegistry.get(characterId)
  if (relive === undefined) return undefined
  const state = deps.combatRegistry.get(characterId)
  const base = state === undefined ? relive.character : applyVitals(relive.character, state)
  // 시작 시점 경험치로 계산한 손실을 재조회 문서에 반영한다. 사이에 훅이 경험치를 바꿨으면 남은 만큼만 뺀다.
  const lostExp = Math.min(change.expLost, base.experience)
  const paid: Character = {
    ...base,
    experience: base.experience - lostExp,
    currentRoom: change.currentRoom ?? base.currentRoom,
  }
  const moved = lowerProficiency(paid, lostExp)
  const character =
    change.arrivedRoom === undefined ? moved : clearPrepareOnArrival(moved, change.arrivedRoom)
  deps.liveRegistry.register({ ...relive, character })
  if (state !== undefined && moved !== paid) syncProficiency(state, character)
  deps.markCharacterDirty(characterId, character)
  return character
}

/**
 * 도망 실행 결과 — 호출자(명령 핸들러·자동 경로)가 각자의 응답으로 옮긴다.
 * - `not-fighting`: 비전투(출구 선택 전). 이벤트·상태 변화 없음.
 * - `events`: 이벤트 열(failed·bounced·fled). 순서는 응답 순서 그대로다.
 * - `internal`: 조립 오류(라이브 미등록·방 미해석·재조회 실패). `error` 이벤트는 호출자가 만든다.
 */
export type FleeRun =
  | { readonly kind: 'not-fighting' }
  | { readonly kind: 'events'; readonly events: readonly ServerEvent[] }
  | { readonly kind: 'internal'; readonly message: string }

/** 출구가 정해진 도망 한 건의 공통 입력 — 도망자·(이미 매긴) 경험치 손실·호출 시각. */
interface Flight {
  readonly characterId: string
  readonly expLost: number
  /** 호출당 1회 읽은 `now` — `character:stats` 유효 최대치 판정 시점. */
  readonly now: number
}

/** 도착 판정을 통과한 이동 — 출발·도착 방, 쓴 출구, 출발 방 번호(재배치 입력). */
interface FleeRoute {
  readonly sourceRoom: RoomNode
  readonly targetRoom: RoomNode
  readonly exit: ExitEdge
  readonly currentRoomId: number
}

type BounceReason = Extract<FleeOutcome, { kind: 'bounced' }>['reason']

/** 되돌아옴 — 재배치·방송 없음. 잃었을 때만 반영·마킹·stats. */
function respondBounced(deps: FleeHandlerDeps, flight: Flight, reason: BounceReason): FleeRun {
  const head = fleeEvent({ kind: 'bounced', reason }, flight.expLost)
  if (flight.expLost === 0) return { kind: 'events', events: [head] }
  const updated = persistChange(deps, flight.characterId, { expLost: flight.expLost })
  if (updated === undefined) return { kind: 'internal', message: LIVE_MISSING }
  return { kind: 'events', events: [head, characterStatsEvent(updated, flight.now)] }
}

/** 통과 — 공용 재배치(leave 방송 → 이동 → 훅 → join 방송) 후 재조회해 반영한다. */
function respondFled(deps: FleeHandlerDeps, flight: Flight, route: FleeRoute): FleeRun {
  const { sourceRoom, targetRoom, exit } = route
  relocateOccupant(
    deps.tryMoveDeps,
    sourceRoom,
    targetRoom,
    { characterId: flight.characterId, currentRoomId: route.currentRoomId },
    { mode: 'flee', exit },
  )
  const updated = persistChange(deps, flight.characterId, {
    expLost: flight.expLost,
    currentRoom: targetRoom.roomId,
    arrivedRoom: targetRoom,
  })
  // 재조회 실패는 재배치 훅이 라이브 엔트리를 지운 조립 오류에서만 생긴다. 점유 이동·방송은 이미 끝났고
  // 되돌리지 않는다 — 이때 문서 위치는 출발 방으로 남는다(조립 오류 한정의 알려진 한계).
  if (updated === undefined) return { kind: 'internal', message: LIVE_MISSING }

  const events: ServerEvent[] = [fleeEvent({ kind: 'fled', direction: exit.name }, flight.expLost)]
  if (flight.expLost > 0) events.push(characterStatsEvent(updated, flight.now))
  events.push({
    type: 'world:room',
    ...projectRoomView(targetRoom, deps, flight.characterId),
  })
  return { kind: 'events', events }
}

/**
 * 도망 실행 코어 — 오라클 command7.c `flee()`의 출구 선택부터 재배치·반영·영속화까지(코드 표지 (2)~(6) = 오라클 단계 2~9, 아래 명령 핸들러
 * 주석의 단계 대응 참조). 명령 핸들러와 자동 경로(`ws/autoFleeWiring.ts`)가 같은 출구 선택·팔라딘 손실·도착 판정·재배치·
 * 은신 해제를 공유한다. 출발 방은 호출자가 넘기지 않고 라이브 문서 `currentRoom`으로 여기서 해석한다.
 * `error` 이벤트와 상관 id는 만들지 않는다 — 호출자가 {@link FleeRun}을 자기 응답으로 옮긴다.
 */
export function runFlee(deps: FleeHandlerDeps, characterId: string, now: number): FleeRun {
  // (2) 라이브 조회 → 출발 방 해석 → flags 1회 합성.
  const live = deps.liveRegistry.get(characterId)
  if (live === undefined) return { kind: 'internal', message: LIVE_MISSING }
  const { character } = live
  const sourceRoom = deps.tryMoveDeps.resolveRoom(character.currentRoom)
  if (sourceRoom === undefined) return { kind: 'internal', message: ROOM_MISSING }
  const flags = composeCharacterFlags(character, now)

  // (3) 출구 선택 — G3a 후보 필터 + 비전투 판정 + 출구별 순차 굴림.
  //     성별은 라이브 문서 `gender`, 소지 무게는 위 flags로 계산한 carryState(착용품 포함)다(이동 핸들러와 같은 출처).
  const selection = selectFleeExit(
    {
      sourceRoom,
      actor: {
        characterId,
        class: character.class,
        flags,
        gender: character.gender,
        carriedWeight: carryState(live, flags).weightCarried,
        dexterity: effectiveStatsAt(character, now)[StatIndex.dexterity],
      },
      currentHour: deps.tryMoveDeps.currentHour(),
    },
    deps.rng,
  )
  if (selection.kind === 'not-fighting') return { kind: 'not-fighting' }
  if (selection.kind === 'failed') {
    return { kind: 'events', events: [fleeEvent({ kind: 'failed' }, 0)] }
  }

  // (4) 출구가 정해졌다 — 은신을 풀고(command7.c:95, #247), 손실을 매기고(오라클 순서) 도착을 판정해
  //     (5) 되돌아옴·(6) 통과로 나눈다. 해제는 재배치 leave 방송보다 앞이다. undefined(미연결 등)면 조회한
  //     엔트리로 폴백한다. 이후 반영(`persistChange`)은 레지스트리를 재조회하므로 해제된 문서 위에 쓴다.
  const { exit } = selection
  const current = (deps.releaseStealth(characterId) ?? live).character
  recordTrack(sourceRoom, exit.name)
  const expLost = paladinFleePenalty(current.class, current.level, current.experience)
  const target = deps.tryMoveDeps.resolveRoom(exit.targetRoomId)
  const arrival = checkFleeArrival(target, current.level)

  const flight: Flight = { characterId, expLost, now }
  if (!arrival.ok) return respondBounced(deps, flight, arrival.reason)
  return respondFled(deps, flight, {
    sourceRoom,
    targetRoom: arrival.room,
    exit,
    currentRoomId: current.currentRoom,
  })
}

/**
 * `combat:flee{id?}` 명령을 오라클 command7.c `flee()`로 연결하는 핸들러 팩토리.
 *
 * ## 오라클 단계 대응
 *   1. 대기 검사(`t < MAX(LT_ATTCK, LT_SPELL ltime)`) — 이식하지 않는다(D2, 죽은 분기).
 *   2~5. 출구 루프(후보 필터 → 첫 후보에서 `ply_is_attacking` → 출구별 굴림) — `selectFleeExit`.
 *        비전투는 `error{rule_rejected}`(D10), 후보 없음·전 굴림 실패는 outcome `failed`다.
 *   6. PHIDDN 해제·출발 방 "도망을 갑니다" 방송 — 출구가 정해진 직후 `releaseStealth`로 해제한다(command7.c:95,
 *      #247 — fled·bounced 모두, 손실과 무관). 방송은 재배치의 leave 방송(`world:presence` moved-out
 *      `fled:true`)이 대신한다. 되돌아오면 방송하지 않는다(D7).
 *   7. 팔라딘 level>20 경험치 손실 — `paladinFleePenalty`. 같은 양으로 숙련도 줄인다(`lowerProficiency`).
 *   8. 대상 방 레벨(command7.c:117)·정원(:125) — `checkFleeArrival`. dangling도 되돌아옴이다(D16).
 *      손실은 되돌아와도 유지되고, 잃었을 때만 반영·마킹·stats를 낸다.
 *   9. 방 이동 — `relocateOccupant`(이동과 공유하는 재배치). 흔적은 은신 해제 뒤·도착 판정 앞에서 기록한다(:102-103).
 *      도착 후 함정 발동(`check_traps`, :131)은 이동 경로와 마찬가지로 이식하지 않았고, 그 가운데 경계(PPREPA)
 *      해제만 반영 문서에 옮긴다(D8 — 도착 방 trap 0·1~7이면 끈다, 되돌아옴은 유지).
 *   후보 필터는 원본 루프의 조건(닫힘·등반·무소지·성별·비행·투명·비밀·NOSEE·시간·경비)을 모두 적용한다.
 *
 * ## 실행 코어 공유
 * 오라클 단계 2~9(코드 표지 (2)~(6))는 `runFlee`가 소유한다. 이 핸들러는 `now`를 1회 읽어 `runFlee`를 부르고 결과를 기존 응답으로
 * 옮길 뿐이다(`not-fighting` → `error{rule_rejected}`, `internal` → `error{internal}`, `events` → 그대로).
 * 자동 도주 경로(`ws/autoFleeWiring.ts`)도 같은 `runFlee`를 불러 출구 선택·팔라딘 손실·도착 판정·재배치·은신 해제를
 * 명령과 똑같이 거친다. 출발 방은 `runFlee`가 라이브 문서 `currentRoom`으로 해석한다(호출자가 방을 넘기지 않는다).
 *
 * 공용 이동 게이트(`evaluateDepartureGates`·`evaluateDestinationGates`)는 타지 않는다 — 전투 게이트에 막히면 도망이 성립하지 않는다.
 * 출발 방 몬스터의 `enemies`는 지우지 않는다(오라클 그대로, 같은 방으로 돌아오면 다시 전투 중이다).
 *
 * ## 응답 순서 (스펙 G3)
 *   - fled: `combat:flee` → (잃었으면) `character:stats` → 도착 방 `world:room`
 *   - failed·bounced: `combat:flee` → (잃었으면) `character:stats`
 *   - 라이브 미등록·출발 방 미해석·되쓰기 재조회 실패: `error{internal}`
 *
 * ## 영속화
 * fled는 손실이 없어도 방 위치가 바뀌므로 새 문서를 1회 마킹한다(P13 — 라이브 참조 in-place 갱신 대신 새 문서).
 * failed는 마킹하지 않는다. bounced는 경험치를 잃었을 때만 핸들러가 마킹한다. 이와 별도로 fled·bounced에서
 * 도망자에게 `hidden`이 남아 있었으면 해제 헬퍼가 해제 문서를 1회 마킹한다(failed는 출구 전이라 풀지 않는다).
 */
export function createFleeHandler(deps: FleeHandlerDeps): CommandHandler {
  return (
    command: ClientCommand,
    actor: ActorContext,
  ): ServerEvent | readonly ServerEvent[] | undefined => {
    // defensive narrow — 라우터는 combat:flee에만 이 핸들러를 연결한다.
    if (command.type !== 'combat:flee') return undefined

    // 시각 1회 → 실행 코어 → 기존 응답으로 매핑(error의 correlationId는 여기서 붙인다).
    const run = runFlee(deps, actor.characterId, deps.now())
    if (run.kind === 'not-fighting') {
      return makeErrorEvent('rule_rejected', NOT_FIGHTING, command.id)
    }
    if (run.kind === 'internal') return makeErrorEvent('internal', run.message, command.id)
    return run.events
  }
}
