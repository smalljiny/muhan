import { bonusOf, type ExitEdge, type RoomNode } from 'shared'
import { hasFlag, XCLOSD, XINVIS, XNOSEE, XSECRT } from './door.js'
import { F_ISSET, MPGUAR, PDINVI, PINVIS, PLEVIT } from './hexFlags.js'
import {
  isFemaleOnlyBlocked,
  isFightingInRoom,
  isFlightBlocked,
  isMaleOnlyBlocked,
  isNakedBlocked,
  isRoomFull,
  isTimeBlocked,
  MOVE_GATE_CLASS,
  type MoveGateActor,
  XCLIMB,
  XDCLIM,
  XPGUAR,
} from './moveGates.js'

/**
 * 도망 순수 계층 — 오라클 command7.c `flee()`의 출구 선택 루프와 도착 판정을 부작용 없는 함수로 옮긴다.
 *
 * 출구 루프(`selectFleeExit`): 출구를 앞에서부터 보며
 *   1. 후보가 아닌 출구는 건너뛴다(G3a 필터: XCLOSD, 등반(XCLIMB·XDCLIM, PLEVIT 없을 때), 무소지(XNAKED, 소지
 *      무게 > 0), 성별(XFEMAL·남성, XMALES·남성 아님), 비행(XFLYSP, PFLYSP 없을 때), XINVIS(PDINVI 없을 때),
 *      XSECRT, XNOSEE, 시간, 경비).
 *   2. 후보에 닿으면 `ply_is_attacking`을 검사하고, 거짓이면 "누구에게서 도망가시려구요?"로 끝난다.
 *      판정은 출구와 무관한 상수라 첫 후보에서 한 번만 본다(D4). 후보가 0개면 검사 없이 실패한다.
 *   3. `mrand(1,100) < 65 + bonus[dex]*5`면 그 출구로 정한다. 실패하면 다음 출구로 간다(D3). 앞쪽 출구일수록
 *      잘 뽑히는 편향도 원본 그대로다.
 *   4. 끝까지 정하지 못하면 실패다.
 *
 * 도착 판정(`checkFleeArrival`): 오라클은 출구를 정하고 손실을 매긴 뒤 `load_rom`한 방의 레벨
 * (command7.c:117)·정원(:125)을 본다. 이동 게이트와 달리 class 면제가 없다(D13).
 *
 * known-divergence:
 *   - D2: 루프 앞의 대기 검사(`t < MAX(LT_ATTCK, LT_SPELL ltime)`)는 과거 시각 비교라 죽은 분기다. 이식하지 않는다.
 *   - D8: 방 흔적(`rom_ptr->track`)은 여기서 쓰지 않는다. 기록 위치(RPTRAK 검사 포함)는 `ws/handlers/flee.ts`다.
 *   - D9: exit flag 52(4바이트 exit flags 범위 밖)를 읽지 않는다. 그 뒤의 `mrand(1,5) < 2` 굴림도 없다.
 *   - D16: dangling 출구(대상 방 없음)도 후보에서 빼지 않는다. 선택 뒤 도착 판정이 되돌린다.
 *
 * 계층: world/ 는 combat/ 을 import하지 않는다. 굴림 seam은 `CombatRng`와 구조가 같은 로컬 타입이다(P6).
 */

/** 도망 굴림 seam — `mrand(min,max)`. combat `CombatRng`와 구조적으로 같아 그대로 대입된다. */
export type FleeRollRng = (min: number, max: number) => number

/**
 * 도망자 최소 shape. `characterId`·`class`·`flags`·`gender`·`carriedWeight`는 `MoveGateActor`와 같은 값·의미다
 * (이동 핸들러와 같은 출처). 도망 쪽 용도:
 *   - characterId: 출발 방 몬스터 `enemies`와 대조해 전투 여부를 본다.
 *   - class: 경비 필터의 class < CARETAKER 조건.
 *   - flags: PLEVIT·PFLYSP·PDINVI·PINVIS를 읽는다.
 *   - gender·carriedWeight: 성별·무소지 필터가 읽는다.
 *   - dexterity: 굴림 임계 `65 + bonusOf(dex)*5`.
 */
export type FleeActor = Pick<
  MoveGateActor,
  'characterId' | 'class' | 'flags' | 'gender' | 'carriedWeight'
> & {
  readonly dexterity: number
}

/** 출구 선택 입력. currentHour는 게임시각(0~23, 오라클 `Time%24`)이다. */
export interface FleeExitInput {
  readonly sourceRoom: RoomNode
  readonly actor: FleeActor
  readonly currentHour: number
}

/** 출구 선택 결과. chosen의 exit 해석(대상 방 조회)은 호출자가 한다. */
export type FleeExitSelection =
  | { readonly kind: 'not-fighting' }
  | { readonly kind: 'failed' }
  | { readonly kind: 'chosen'; readonly exit: ExitEdge }

/** 도착 판정 결과. 거부면 reason이 `combat:flee` bounced 문구다. */
export type FleeArrivalResult =
  { readonly ok: true; readonly room: RoomNode } | { readonly ok: false; readonly reason: string }

/** 굴림 기본 임계 — `mrand(1,100) < 65 + bonus[dex]*5`(command7.c flee 루프). */
const FLEE_BASE_CHANCE = 65
/** dex 보너스 1당 임계 가산. */
const FLEE_DEX_STEP = 5

/**
 * 경비 필터 — XPGUAR 출구이고 출발 방에 MPGUAR 몬스터가 있으며 이동자가 PINVIS 없고 class < CARETAKER면
 * 막힌다. 오라클 flee는 이동 `move()`와 달리 MDINVI 분기·SUB_DM 임계가 없다.
 */
function isGuarded(exit: ExitEdge, room: RoomNode, actor: FleeActor): boolean {
  if (!hasFlag(exit.flags, XPGUAR)) return false
  if (F_ISSET(actor.flags, PINVIS) || actor.class >= MOVE_GATE_CLASS.CARETAKER) return false
  return room.creatures.some((creature) => F_ISSET(creature.flags, MPGUAR))
}

/**
 * 등반 술어 — (XCLIMB ∨ XDCLIM) ∧ ¬PLEVIT. 도망은 낙상 없는 단순 제외다.
 */
export function isFleeClimbBlocked(exit: ExitEdge, flags: string): boolean {
  const climb = hasFlag(exit.flags, XCLIMB) || hasFlag(exit.flags, XDCLIM)
  return climb && !F_ISSET(flags, PLEVIT)
}

/**
 * 몸 조건 필터 — 등반 → 무소지 → XFEMAL → XMALES → 비행. 오라클 command7.c flee 루프의 XCLOSD 다음 순서 그대로며,
 * 판정식은 이동 게이트와 공용 술어를 쓴다.
 */
function isBodyBlocked(exit: ExitEdge, actor: FleeActor): boolean {
  return (
    isFleeClimbBlocked(exit, actor.flags) ||
    isNakedBlocked(exit, actor.carriedWeight) ||
    isFemaleOnlyBlocked(exit, actor.gender) ||
    isMaleOnlyBlocked(exit, actor.gender) ||
    isFlightBlocked(exit, actor.flags)
  )
}

/** G3a 후보 필터 — 오라클 루프의 `continue` 조건 1~8 전체를 원본 순서로 본다. */
function isFleeCandidate(exit: ExitEdge, input: FleeExitInput): boolean {
  const { actor } = input
  if (hasFlag(exit.flags, XCLOSD)) return false
  if (isBodyBlocked(exit, actor)) return false
  if (!F_ISSET(actor.flags, PDINVI) && hasFlag(exit.flags, XINVIS)) return false
  if (hasFlag(exit.flags, XSECRT)) return false
  if (hasFlag(exit.flags, XNOSEE)) return false
  if (isTimeBlocked(exit, input.currentHour) !== undefined) return false
  return !isGuarded(exit, input.sourceRoom, actor)
}

/**
 * 도망 출구를 고른다. 후보 필터 → 첫 후보에서 비전투 판정(굴림 0회) → 후보마다 `rng(1,100)` 1회 굴림 순이다.
 * 순수 함수 — 입력을 변형하지 않는다. rng 호출 외 부작용이 없다.
 */
export function selectFleeExit(input: FleeExitInput, rng: FleeRollRng): FleeExitSelection {
  const candidates = input.sourceRoom.exits.filter((exit) => isFleeCandidate(exit, input))
  if (candidates.length === 0) return { kind: 'failed' }
  if (!isFightingInRoom(input.sourceRoom, input.actor.characterId)) return { kind: 'not-fighting' }
  const threshold = FLEE_BASE_CHANCE + bonusOf(input.actor.dexterity) * FLEE_DEX_STEP
  const exit = candidates.find(() => rng(1, 100) < threshold)
  return exit === undefined ? { kind: 'failed' } : { kind: 'chosen', exit }
}

/**
 * 도망 도착 판정 — dangling → 레벨 → 정원 순으로 본다. class 면제가 없어 입력은 도망자 level뿐이다(D13).
 *
 * 레벨: `lolevel > level || (hilevel && level > hilevel)`이면 "어떤 힘에 의해 다시 되돌아 왔습니다."
 * (command7.c:117, 원문 마침표 유지). 레벨 필드는 선택 필드라 `?? 0`(제한 없음)으로 읽는다.
 * 정원: 이동 정원 게이트와 같은 근사(`isRoomFull`)로 "도망갈려는 방의 정원이 가득 찼습니다!"(command7.c:125).
 * dangling은 오라클이 검사하지 않고 출발 방에 남는 경우로, 이동 dangling 게이트 문구를 재사용한다(D16).
 */
export function checkFleeArrival(
  targetRoom: RoomNode | undefined,
  level: number,
): FleeArrivalResult {
  if (targetRoom === undefined) return { ok: false, reason: '그쪽으로 지도가 없습니다' }
  const lolevel = targetRoom.lolevel ?? 0
  const hilevel = targetRoom.hilevel ?? 0
  if (lolevel > level || (hilevel !== 0 && level > hilevel)) {
    return { ok: false, reason: '어떤 힘에 의해 다시 되돌아 왔습니다.' }
  }
  if (isRoomFull(targetRoom)) {
    return { ok: false, reason: '도망갈려는 방의 정원이 가득 찼습니다!' }
  }
  return { ok: true, room: targetRoom }
}
