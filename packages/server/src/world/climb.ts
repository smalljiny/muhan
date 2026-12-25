import { bonusOf, type ExitEdge } from 'shared'
import { hasFlag } from './door.js'
import { F_ISSET, OCLIMB, PLEVIT } from './hexFlags.js'
import { XCLIMB, XDCLIM, XREPEL } from './moveGates.js'
import type { WorldMrand } from './worldRng.js'

/**
 * 등반 낙상 순수 계층 — 오라클 command2.c:443-465(`move()`의 등반 단계)와 player.c:1270-1281(`fall_ply`)을
 * 부작용 없는 함수로 옮긴다. 피해 반영·사망 처리·방송은 호출부가 결과(`ClimbOutcome`)를 보고 한다.
 *
 * 판정 순서:
 *   1. `(XCLIMB ∨ XREPEL) ∧ ¬PLEVIT`일 때만 굴린다. XDCLIM 단독 출구는 굴리지 않는다(D8).
 *   2. `fall = (XDCLIM ? 50 : 0) + 50 − fall_ply`, `mrand(1,100) < fall`이면 낙상이다(strict).
 *   3. 낙상 피해 `mrand(5, 15 + fall/10)`. `hpcur ≤ 피해`면 사망, 아니면 부상이다.
 *   4. 부상 뒤 XCLIMB 출구면 이동을 멈추고, XREPEL만 있으면 이동을 계속한다.
 *
 * 계층: world/ 는 ws/·combat/ 을 import하지 않는다. 굴림 seam은 world/ 공용 `WorldMrand`다.
 */

/** 등반 굴림 seam — `mrand(min,max)`. world/ 공용 `WorldMrand`의 별칭이라 combat `CombatRng`가 그대로 대입된다. */
export type ClimbRng = WorldMrand

/** 등반 단계 결과. `hurt.halts`가 참이면 이동이 그 자리에서 멈춘다(XCLIMB). */
export type ClimbOutcome =
  | { readonly kind: 'none' }
  | { readonly kind: 'hurt'; readonly damage: number; readonly halts: true }
  | { readonly kind: 'hurt'; readonly damage: number; readonly halts: false }
  | { readonly kind: 'died' }

/** 낙상이 일어난 경우의 결과 — 피해 반영 단계가 받는다. */
export type FallOutcome = Exclude<ClimbOutcome, { kind: 'none' }>

/**
 * 낙상 피해 반영 단계가 받는 이동자 최소 shape. flags는 호출부가 이동 시각으로 합성한 스냅샷이며 관찰자
 * 투명 필터가 읽는다. world/ 가 ws/ 에 의존하지 않도록 여기 둔다.
 */
export type FallActor = {
  readonly characterId: string
  readonly currentRoomId: number
  readonly flags: string
}

/** 낙상 저항 계산이 읽는 소지품 최소 구조 — 라이브 소유 문서의 `equipped`·`flags`·`pdice`. */
export type ClimbGearItem = {
  readonly equipped: boolean
  readonly flags: string
  readonly pdice: number
}

/** 등반 판정 입력. fallResistance는 `fallResistance(dex, inventory)` 결과다. */
export type ClimbInput = {
  readonly exit: ExitEdge
  readonly flags: string
  readonly hpCurrent: number
  readonly fallResistance: number
}

/** 이 출구로 이동할 때 낙상 굴림이 필요한지 — `(XCLIMB ∨ XREPEL) ∧ ¬PLEVIT`(command2.c:443-444). */
export function isClimbRollRequired(exit: ExitEdge, flags: string): boolean {
  const climb = hasFlag(exit.flags, XCLIMB) || hasFlag(exit.flags, XREPEL)
  return climb && !F_ISSET(flags, PLEVIT)
}

/**
 * 낙상 저항 — `bonus[dex]*5 + Σ(착용 OCLIMB 아이템 pdice*3)`(player.c `fall_ply`). 원본은 `ready[]`(착용 슬롯)만
 * 보므로 미착용 아이템은 세지 않는다. dexterity는 유효 민첩(`effectiveStatsAt`)이다.
 */
export function fallResistance(dexterity: number, inventory: readonly ClimbGearItem[]): number {
  const gear = inventory
    .filter((item) => item.equipped && F_ISSET(item.flags, OCLIMB))
    .reduce((sum, item) => sum + item.pdice * 3, 0)
  return bonusOf(dexterity) * 5 + gear
}

/**
 * 등반 단계 판정. 발동하지 않으면 rng를 부르지 않는다. 발동하면 낙상 굴림 1회, 낙상이면 피해 굴림 1회를
 * 더 부른다. fall ≤ 1이어서 낙상할 수 없어도 원본처럼 굴림은 소비한다.
 */
export function resolveClimb(input: ClimbInput, rng: ClimbRng): ClimbOutcome {
  const { exit, flags, hpCurrent } = input
  if (!isClimbRollRequired(exit, flags)) return { kind: 'none' }

  const fall = (hasFlag(exit.flags, XDCLIM) ? 50 : 0) + 50 - input.fallResistance
  if (rng(1, 100) >= fall) return { kind: 'none' }

  const damage = rng(5, 15 + Math.trunc(fall / 10))
  if (hpCurrent <= damage) return { kind: 'died' }
  return hasFlag(exit.flags, XCLIMB)
    ? { kind: 'hurt', damage, halts: true }
    : { kind: 'hurt', damage, halts: false }
}
