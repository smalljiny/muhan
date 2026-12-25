import { withJosa } from 'shared'
import { F_ISSET, MDINVI, MPGUAR, PINVIS } from './hexFlags.js'
import {
  capacityGate,
  closedGate,
  combatGate,
  danglingGate,
  familyGate,
  familyOnlyGate,
  flightGate,
  genderGate,
  guardGate,
  isFemaleOnlyBlocked,
  isTimeBlocked,
  levelGate,
  lockedGate,
  marriageGate,
  MOVE_GATE_CLASS,
  nakedGate,
  silenceGate,
  timeGate,
  type MoveGateInput,
  type MoveGateResult,
} from './moveGates.js'
import type { MoveProfile } from './tryMove.js'

/**
 * `go` 게이트 — 원본 `go`(command6.c:76-356)의 거부 판정 순서와 문구를 이식한다.
 *
 * 규칙(D5·D6·D7):
 *   - 판정은 `moveGates.ts`의 원 게이트 함수 하나로 한다. 이 모듈은 판정식을 새로 쓰지 않고, 원 함수가
 *     거부했을 때만 같은 입력으로 `go` 문구를 만든다(`wrapGate`). 그래서 이동과 `go`의 조건이 갈라지지 않는다.
 *   - 출발 측 순서는 원본 `go`대로 무소지(:159)가 성별(:164·:169)보다 앞이다. `move`는 성별이 앞이다.
 *   - 목적지 측 순서는 이동과 같다(:253-291).
 *   - 문구는 원문 그대로 끝 마침표를 보존한다. `%M%j`는 몬스터 이름의 받침으로 고른다.
 *     레벨 상한 문구는 원문 결함대로 `hilevel + 1`을 표시한다(판정은 `hilevel` 그대로).
 *   - 경비 문구의 몬스터 이름은 `guardGate`가 거부한 뒤에만 같은 탐색식으로 찾는다(`moveGates.ts`가
 *     차단 몬스터 탐색을 export하지 않아서다). 같은 몬스터를 고름은 property 테스트가 고정한다.
 */

/** `go` 원문 문구 표(§1.1.2의 1~13·18~24행). 함수 항목은 원문 `%d`·`%M` 자리를 채운다. */
export const GO_TEXT = {
  /** command6.c:95 */
  noArgument: '어디로 가고 싶으세요?',
  /** command6.c:103 */
  exitNotFound: '그런 출구는 없습니다.',
  /** command6.c:108 */
  silenced: '당신은 움직일 수가 없습니다.',
  /** command6.c:113 */
  fighting: '싸우는 중에는 이동할 수 없습니다.',
  /** command6.c:118 */
  locked: '그 출구는 잠겨 있습니다.',
  /** command6.c:122 */
  closed: '그 출구는 닫혀 있습니다.',
  /** command6.c:127 */
  flyOnly: '그곳에는 날아서만 갈 수 있습니다.',
  /** command6.c:133 */
  nightOnly: '그 출구는 밤에만 갈 수 있습니다.',
  /** command6.c:138 */
  dayOnly: '그 출구로는 낮에만 갈 수 있습니다.',
  /** command6.c:147·151 — `%M%j`는 이름의 받침으로 고른다. */
  guard: (name: string): string => `${withJosa(name, '이/가')} 당신의 길을 막습니다.`,
  /** command6.c:160 */
  naked: '뭘 가지고는 들어갈 수 없습니다.',
  /** command6.c:165 */
  femaleOnly: '여성만 들어갈 수 있습니다. 여탕인가~~',
  /** command6.c:170 */
  maleOnly: '남성만 들어갈 수 있습니다.',
  /** command6.c:247 */
  dangling: '그 방향의 지도가 없습니다.',
  /** command6.c:254 */
  levelMin: (lolevel: number): string => `레벨 ${lolevel} 이상이어야 그 곳으로 갈 수 있습니다.`,
  /** command6.c:260-261 — 원문대로 `hilevel + 1`을 표시한다. */
  levelMax: (hilevel: number): string => `그곳으로 갈려면 레벨 ${hilevel + 1}이하여야만 합니다.`,
  /** command6.c:267 */
  capacity: '그 방에 있는 사용자가 너무 많습니다.',
  /** command6.c:271 */
  family: '그곳에는 패거리 가입자만 갈 수 있습니다.',
  /** command6.c:275 */
  familyOnly: '그곳은 당신이 갈 수 없는 곳입니다.',
  /** command6.c:289 */
  marriage: '그곳은 사유지입니다.',
} as const

/** 이름 붙은 `go` 게이트. name은 이동 게이트와 같은 행 식별자다. */
export interface GoGate {
  readonly name: string
  readonly evaluate: (input: MoveGateInput) => MoveGateResult
}

/** 원 게이트가 거부하면 같은 입력으로 만든 `go` 문구로 바꾸고, 통과면 그대로 돌려준다. */
function wrapGate(
  name: string,
  moveGate: (input: MoveGateInput) => MoveGateResult,
  goReason: (input: MoveGateInput) => string,
): GoGate {
  return {
    name,
    evaluate: (input) => {
      const result = moveGate(input)
      return result.ok ? result : { ok: false, reason: goReason(input) }
    },
  }
}

/** 시간 게이트 거부 갈래 — XNGHTO 낮이면 밤 전용, 아니면 낮 전용(timeGate와 같은 isTimeBlocked). */
function timeReason(input: MoveGateInput): string {
  return isTimeBlocked(input.exit, input.currentHour) === 'night-only'
    ? GO_TEXT.nightOnly
    : GO_TEXT.dayOnly
}

/** 성별 게이트 거부 갈래 — genderGate처럼 XFEMAL을 먼저 본다. */
function genderReason(input: MoveGateInput): string {
  return isFemaleOnlyBlocked(input.exit, input.actor.gender) ? GO_TEXT.femaleOnly : GO_TEXT.maleOnly
}

/**
 * 경비 게이트 거부 문구 — guardGate와 같은 탐색식(`MPGUAR && (!PINVIS || MDINVI)`의 첫 몬스터)으로
 * 차단 몬스터 이름을 찾는다. guardGate가 거부한 뒤에만 불리므로 항상 찾는다.
 */
function guardReason(input: MoveGateInput): string {
  const invisible = F_ISSET(input.actor.flags, PINVIS)
  const blocker = input.sourceRoom.creatures.find(
    (creature) =>
      F_ISSET(creature.flags, MPGUAR) && (!invisible || F_ISSET(creature.flags, MDINVI)),
  )
  return GO_TEXT.guard(blocker?.name ?? '')
}

/** 레벨 게이트 거부 갈래 — levelGate와 같은 하한 조건이면 하한, 아니면 상한 문구다. */
function levelReason(input: MoveGateInput): string {
  const lolevel = input.targetRoom?.lolevel ?? 0
  const hilevel = input.targetRoom?.hilevel ?? 0
  const { level, class: cls } = input.actor
  return lolevel > level && cls < MOVE_GATE_CLASS.INVINCIBLE
    ? GO_TEXT.levelMin(lolevel)
    : GO_TEXT.levelMax(hilevel)
}

/** 고정 문구를 돌려주는 거부 문구 함수. */
const fixed = (text: string) => (): string => text

/** 출발 측 `go` 게이트(command6.c:107-172 + dangling 1b) — 무소지가 성별 앞이다. */
export const GO_DEPARTURE_GATES: readonly GoGate[] = [
  wrapGate('dangling', danglingGate, fixed(GO_TEXT.dangling)), // :245-249(이동처럼 1b로 재정렬)
  wrapGate('침묵', silenceGate, fixed(GO_TEXT.silenced)), // :107-110
  wrapGate('전투', combatGate, fixed(GO_TEXT.fighting)), // :112-115
  wrapGate('XLOCKD', lockedGate, fixed(GO_TEXT.locked)), // :117-120
  wrapGate('XCLOSD', closedGate, fixed(GO_TEXT.closed)), // :121-124
  wrapGate('비행', flightGate, fixed(GO_TEXT.flyOnly)), // :126-129
  wrapGate('시간', timeGate, timeReason), // :131-140
  wrapGate('경비', guardGate, guardReason), // :142-157
  wrapGate('무소지', nakedGate, fixed(GO_TEXT.naked)), // :159-162
  wrapGate('성별', genderGate, genderReason), // :164-172
]

/** 목적지 측 `go` 게이트(command6.c:253-291) — 이동 목적지 순서와 같다. */
export const GO_DESTINATION_GATES: readonly GoGate[] = [
  wrapGate('레벨', levelGate, levelReason), // :253-263
  wrapGate('정원', capacityGate, fixed(GO_TEXT.capacity)), // :264-268
  wrapGate('패거리', familyGate, fixed(GO_TEXT.family)), // :269-272
  wrapGate('패거리전용', familyOnlyGate, fixed(GO_TEXT.familyOnly)), // :273-276
  wrapGate('결혼', marriageGate, fixed(GO_TEXT.marriage)), // :277-291
]

/** 출발 측 `go` 게이트 이름 순서 — 순서 검증 테스트에 노출한다. */
export const GO_DEPARTURE_GATE_ORDER: readonly string[] = GO_DEPARTURE_GATES.map((g) => g.name)

/** 목적지 측 `go` 게이트 이름 순서 — 순서 검증 테스트에 노출한다. */
export const GO_DESTINATION_GATE_ORDER: readonly string[] = GO_DESTINATION_GATES.map((g) => g.name)

/** 게이트 목록을 순서대로 평가해 첫 거부를 반환한다. 모두 통과하면 `{ok: true}`. */
function evaluate(gates: readonly GoGate[], input: MoveGateInput): MoveGateResult {
  for (const gate of gates) {
    const result = gate.evaluate(input)
    if (!result.ok) return result
  }
  return { ok: true }
}

/** 출발 측 `go` 게이트를 순차 평가한다. 순수 함수 — 입력을 변형하지 않는다. */
export function evaluateGoDepartureGates(input: MoveGateInput): MoveGateResult {
  return evaluate(GO_DEPARTURE_GATES, input)
}

/** 목적지 측 `go` 게이트를 순차 평가한다. 순수 함수 — 입력을 변형하지 않는다. */
export function evaluateGoDestinationGates(input: MoveGateInput): MoveGateResult {
  return evaluate(GO_DESTINATION_GATES, input)
}

/** `go` 이동 프로필(D8) — go 게이트·출구 없음 문구·named 문맥에 공격 대기(:204-210, 문구는 호출부)를 싣는다. */
export const createGoMoveProfile = (attackWait: MoveProfile['attackWait']): MoveProfile => ({
  evaluateDeparture: evaluateGoDepartureGates,
  evaluateDestination: evaluateGoDestinationGates,
  noExitReason: GO_TEXT.exitNotFound,
  mode: 'named',
  attackWait,
})
