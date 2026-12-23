import type { ObjectInstance } from 'shared'
import { SUB_DM } from '../combat/constants.js'
import type { CombatRng } from '../combat/dice.js'
import { F_ISSET } from '../world/hexFlags.js'
import { ONEWEV, ONOBUN } from './flags.js'

/**
 * 태워 순수 판정 — 오라클 `burn`(command2.c:1692-1754)의 게이트·행운 식·보상 가산을 순수 함수로 옮긴다
 * (스펙 §1.1.1·§3.3). 상태를 바꾸지 않는다 — 대기·은신 해제·대상 해석·등록·마킹·전송은 핸들러가 한다.
 *
 * 게이트 순서(오라클 그대로, 앞 게이트가 이긴다):
 * 1. `no-burn` — ONOBUN(:1724-1727). class와 무관하다(DM도 막힌다).
 * 2. `quest` — `questnum && class < SUB_DM && shotscur > 0`(:1729-1732).
 * 3. `event` — `ONEWEV && class < SUB_DM && shotscur > 0`(:1733-1736).
 * 4. `incinerate` — 통과. 내용물은 검사하지 않는다(`give`와 다르다).
 *
 * 순수 함수 — 입력을 변형하지 않는다.
 */

/** 원문 문구 표(§1.1.1 1·4~7행). 끝 문장부호를 보존한다(D4). */
export const INCINERATE_TEXT = {
  /**
   * command2.c:1704. 서버는 보내지 않는다. 빈 대상은 입력란(interpretIncinerateCommand.ts)이 같은 문구로
   * 막고 와이어도 거부한다. 원문 대조용이다.
   */
  noTarget: '무엇을 태우시려구요?',
  /** command2.c:1721 */
  notCarried: '당신은 그런것을 갖고 있지 않습니다.',
  /** command2.c:1725 */
  noBurn: '소각할수 없는 아이템입니다.',
  /** command2.c:1730 */
  quest: '임무 아이템은 태우지 못합니다.',
  /** command2.c:1734 */
  event: '이벤트 아이템은 소각할수 없습니다.',
} as const

/** `judgeIncinerate` 입력 — 대상 물건은 핸들러가 이미 찾았다. */
export interface IncinerateInput {
  readonly object: Pick<ObjectInstance, 'flags' | 'questnum' | 'shotscur'>
  /** 태우는 사람 class — SUB_DM(11) 이상이면 임무·이벤트 게이트를 통과한다. */
  readonly actorClass: number
}

/** 태워 판정 결과 — 거부 3종과 성공 1종의 판별 유니온. */
export type IncinerateOutcome =
  | { readonly kind: 'no-burn' }
  | { readonly kind: 'quest' }
  | { readonly kind: 'event' }
  | { readonly kind: 'incinerate' }

/** 물건 하나 태우기를 판정한다(§1.1.1 5~7행). */
export function judgeIncinerate(input: IncinerateInput): IncinerateOutcome {
  const { object, actorClass } = input
  if (F_ISSET(object.flags, ONOBUN)) return { kind: 'no-burn' }
  // 임무·이벤트는 class < SUB_DM이고 충전이 남아 있을 때만 막는다(SUB_DM(11)은 통과).
  const gated = actorClass < SUB_DM && object.shotscur > 0
  if (gated && object.questnum !== 0) return { kind: 'quest' }
  if (gated && F_ISSET(object.flags, ONEWEV)) return { kind: 'event' }
  return { kind: 'incinerate' }
}

/** 행운 주기와 잔여 — `% 250 == 9`(:1745). */
const JACKPOT_PERIOD = 250
const JACKPOT_RESIDUE = 9

/**
 * 행운 굴림 — `((time(0) + mrand(1,100)) % 250) == 9`(:1745)를 그대로 옮긴다(D5).
 * `wallClockSec`는 epoch 초, `rng`는 정확히 한 번 `(1, 100)`으로 부른다. 균등 1/250이 아니다.
 */
export function rollJackpot(wallClockSec: number, rng: CombatRng): boolean {
  return (wallClockSec + rng(1, 100)) % JACKPOT_PERIOD === JACKPOT_RESIDUE
}

/** 기본 보상(:1742-1743)과 행운 추가 보상(:1748-1749). */
const BASE_GOLD = 4
const BASE_EXPERIENCE = 1
const JACKPOT_GOLD = 100000
const JACKPOT_EXPERIENCE = 10

/** 상한 포화 가산(D8) — 원본은 `long` 넘침을 검사하지 않지만 포트는 안전한 정수에서 멈춘다. */
function saturatingAdd(value: number, amount: number): number {
  return Math.min(value + amount, Number.MAX_SAFE_INTEGER)
}

/** 보상 가산 대상 — 금화·경험치만 읽고 나머지는 그대로 복사한다. */
interface RewardTarget {
  readonly gold: number
  readonly experience: number
}

/**
 * 태운 보상을 더한 새 객체를 돌려준다 — 금화 +4·경험치 +1, 행운이면 추가로 +100000·+10(§1.1.1 9·10행).
 * 입력 객체는 바꾸지 않는다.
 */
export function applyIncinerateReward<T extends RewardTarget>(character: T, jackpot: boolean): T {
  const gold = BASE_GOLD + (jackpot ? JACKPOT_GOLD : 0)
  const experience = BASE_EXPERIENCE + (jackpot ? JACKPOT_EXPERIENCE : 0)
  return {
    ...character,
    gold: saturatingAdd(character.gold, gold),
    experience: saturatingAdd(character.experience, experience),
  }
}
