import { bonusOf } from 'shared'
import type { CombatRng, DiceSpec } from './dice.js'
import { mdice } from './dice.js'
import { ASSASSIN, BARBARIAN, CARETAKER, FIGHTER, INVINCIBLE, THIEF } from './constants.js'
import { F_ISSET, MNOCIR, MUNDED } from '../world/hexFlags.js'

/**
 * 직업 전투 기술(기습·교란·맹공·차기) 순수 규칙 — 원본 command7.c:342-522(backstab),
 * command8.c:340-477(circle)·487-703(bash)·1157-1336(kick).
 *
 * - 모든 `/`는 C 정수 나눗셈 = `Math.trunc`(음수 armor에서 floor와 갈린다).
 * - D4 명중: `mrand(1,20) >= thaco − trunc(armor/8) (+2 기습)`. 근접 공격의 PFEARS·PBLIND 보정과
 *   1d30 굴림은 쓰지 않는다. 기습은 은신(PHIDDN)이 아니면 임계 21(1d20으로 불가능).
 * - D5 피해: 힘 보너스·숙련·치명타·불발·PALADIN 보정·다중공격이 없다. 맹공 맨손·차기의 자기
 *   주사위는 호출부가 `playerSelfDice`(PUPDMG pdice +5 포함)로 넘긴다.
 * - D6: 성공률의 레벨·민첩·힘은 유효값(전투상태 `dexterity`·`effectiveStrength`)이다.
 * - 부작용 없음. 굴림은 `CombatRng` 주입이며, 한 기술의 굴림 순서는 호출부가 아래 순서로 함수를
 *   부르는 것으로 지킨다:
 *   기습 `rollSkillHit → backstabDamage(mdice → (도둑) mrand(20,35))`,
 *   교란 `rollSkillChance → (성공) circleDuration`,
 *   맹공 `rollSkillChance → rollSkillHit → bashBefuddleDuration → bashDamage(mdice → (권법가·검사) 1d100)`,
 *   차기 `rollSkillChance → rollSkillHit → kickDamage`.
 */

/** 기술 키 — 원본 함수 이름. */
export const MELEE_SKILLS = ['backstab', 'circle', 'bash', 'kick'] as const
export type MeleeSkill = (typeof MELEE_SKILLS)[number]

/** 기술별 허용 클래스(command7.c:352, command8.c:361·508·1174). `class >= INVINCIBLE`은 별도로 모두 허용. */
export const MELEE_SKILL_CLASSES: Readonly<Record<MeleeSkill, readonly number[]>> = {
  backstab: [THIEF, ASSASSIN],
  circle: [FIGHTER, BARBARIAN],
  bash: [FIGHTER, BARBARIAN],
  kick: [BARBARIAN],
}

/** 클래스 자격 — 허용 클래스이거나 `class >= INVINCIBLE`. */
export function canUseMeleeSkill(skill: MeleeSkill, cls: number): boolean {
  return MELEE_SKILL_CLASSES[skill].includes(cls) || cls >= INVINCIBLE
}

/** 대기 슬롯 — LT_ATTCK(`nextAttackAt`) 또는 LT_KICK(`nextKickAt`). */
export type MeleeSkillSlot = 'attack' | 'kick'
export const MELEE_SKILL_SLOT: Readonly<Record<MeleeSkill, MeleeSkillSlot>> = {
  backstab: 'attack',
  circle: 'attack',
  bash: 'attack',
  kick: 'kick',
}

/** `(level + 3)/4` — 원본 성공률 식의 레벨 단계. */
export function circleLevel(level: number): number {
  return Math.trunc((level + 3) / 4)
}

/** 성공률 입력 — 공격자(유효 능력치, D6). */
export interface SkillAttacker {
  readonly level: number
  readonly dexterity: number
  readonly effectiveStrength: number
  readonly class: number
  /** PBLIND. */
  readonly blind: boolean
}

/**
 * 성공률 입력 — 대상. `flags`는 대상의 flag hex(몬스터 M-flag 또는 사람 P-flag)다.
 * MUNDED 감산은 원본대로 몬스터에만(`crt_ptr->type == MONSTER`), MNOCIR 검사는 종류 구분 없이
 * 같은 비트를 읽는다(command8.c:435 — 사람이면 같은 비트 44가 PSILNC).
 */
export interface SkillTarget {
  readonly kind: 'monster' | 'player'
  readonly level: number
  readonly dexterity: number
  readonly flags?: string
}

/** 세 식의 공통 머리: `50 + Δcircle*10 + Δbonus[민첩]*2`. */
function baseChance(a: SkillAttacker, t: SkillTarget): number {
  return (
    50 +
    (circleLevel(a.level) - circleLevel(t.level)) * 10 +
    (bonusOf(a.dexterity) - bonusOf(t.dexterity)) * 2
  )
}

/** 교란 성공률 상한 — command8.c:434. */
const CIRCLE_CHANCE_CAP = 80
/** 맹공·차기 성공률 상한 — command8.c:612·1278. */
const STRIKE_CHANCE_CAP = 85
/** 맹공·차기 실명 상한 — command8.c:614·1280(실명은 앞 단계가 거부하므로 원본에서도 도달 불가). */
const STRIKE_BLIND_CAP = 20
/** 권법가·초월(`class > INVINCIBLE`) 가산 — command8.c:611·1276·1277. */
const STRIKE_CLASS_BONUS = 5

/** 교란 성공률 — command8.c:430-436. 음수 하한 없음. */
export function circleChance(a: SkillAttacker, t: SkillTarget): number {
  const flags = t.flags ?? ''
  let chance = baseChance(a, t)
  if (t.kind === 'monster' && F_ISSET(flags, MUNDED)) chance -= 5 + circleLevel(t.level) * 2
  chance = Math.min(CIRCLE_CHANCE_CAP, chance)
  if (F_ISSET(flags, MNOCIR) || a.blind) chance = 1
  return chance
}

/** 맹공·차기 공통 — 힘 보너스 ×3, 권법가 +5, (차기) 초월 +5, 상한 85, 실명 상한 20. */
function strikeChance(a: SkillAttacker, t: SkillTarget, transcendBonus: boolean): number {
  let chance = baseChance(a, t) + bonusOf(a.effectiveStrength) * 3
  if (a.class === BARBARIAN) chance += STRIKE_CLASS_BONUS
  if (transcendBonus && a.class > INVINCIBLE) chance += STRIKE_CLASS_BONUS
  chance = Math.min(STRIKE_CHANCE_CAP, chance)
  if (a.blind) chance = Math.min(STRIKE_BLIND_CAP, chance)
  return chance
}

/** 맹공 성공률 — command8.c:608-614. */
export function bashChance(a: SkillAttacker, t: SkillTarget): number {
  return strikeChance(a, t, false)
}

/** 차기 성공률 — command8.c:1273-1280. */
export function kickChance(a: SkillAttacker, t: SkillTarget): number {
  return strikeChance(a, t, true)
}

/** 기습 은신 가산 — command7.c:476. */
const BACKSTAB_HIT_BONUS = 2
/** 기습 비은신 임계 — command7.c:478(1d20 최대 20보다 크다). */
const BACKSTAB_UNHIDDEN_THRESHOLD = 21

/**
 * 명중 임계 — `thaco − trunc(armor/8)`, 기습 +2, 기습 비은신 21
 * (command7.c:476-478, command8.c:628·1284).
 */
export function skillHitThreshold(input: {
  readonly skill: MeleeSkill
  readonly thaco: number
  readonly armor: number
  /** 기습 직전 PHIDDN 스냅샷. 기습이 아니면 무시. */
  readonly hidden: boolean
}): number {
  const n = input.thaco - Math.trunc(input.armor / 8)
  if (input.skill !== 'backstab') return n
  return input.hidden ? n + BACKSTAB_HIT_BONUS : BACKSTAB_UNHIDDEN_THRESHOLD
}

/** 1d20 명중 — `mrand(1,20) >= n`. */
export function rollSkillHit(rng: CombatRng, threshold: number): boolean {
  return rng(1, 20) >= threshold
}

/** 1d100 성공률 — `mrand(1,100) <= chance`(command8.c:447·616·1282). */
export function rollSkillChance(rng: CombatRng, chance: number): boolean {
  return rng(1, 100) <= chance
}

/** 기습 비도둑(자객·≥무적) 배수 — command7.c:488. */
const BACKSTAB_MULTIPLIER = 5

/**
 * 기습 피해 — command7.c:481-488. `mdice(dice)` 뒤 도둑은 `× trunc(mrand(20,35)/10)`(2 또는 3),
 * 그 외는 ×5. `dice`는 착용 무기(원본은 맨손이면 자기 주사위로 떨어지나 무기 단계가 먼저 막는다).
 */
export function backstabDamage(
  rng: CombatRng,
  input: { readonly dice: DiceSpec; readonly attackerClass: number },
): number {
  const n = mdice(input.dice, rng)
  if (input.attackerClass === THIEF) return n * Math.trunc(rng(20, 35) / 10)
  return n * BACKSTAB_MULTIPLIER
}

/** 맹공 피해 결과 — `damage`는 대상 `class > CARETAKER` 상한 전, `ledgerAmount`는 검사 보정 전 `min(hp, n)`. */
export interface BashDamage {
  readonly damage: number
  readonly ledgerAmount: number
}

/**
 * 맹공 피해 — command8.c:636-660. 무기 `trunc(mdice*1.5)`, 맨손 `mdice(자기)*3` →
 * 권법가 `1d100 > 50`이면 `trunc(n*1.5)`, 검사 `1d100 > 50`이면 `n*3` → 원장 `min(hp, n)` →
 * 검사 `max(trunc(hp/4), n)`. 혼동 지속(`bashBefuddleDuration`)은 이 함수 **전에** 굴린다.
 */
export function bashDamage(
  rng: CombatRng,
  input: {
    readonly weapon: DiceSpec | null
    readonly selfDice: DiceSpec
    readonly attackerClass: number
    readonly targetHp: number
  },
): BashDamage {
  let n =
    input.weapon !== null
      ? Math.trunc(mdice(input.weapon, rng) * 1.5)
      : mdice(input.selfDice, rng) * 3
  if (input.attackerClass === BARBARIAN && rng(1, 100) > 50) n = Math.trunc(n * 1.5)
  if (input.attackerClass === FIGHTER && rng(1, 100) > 50) n = n * 3
  const ledgerAmount = Math.min(input.targetHp, n)
  if (input.attackerClass === FIGHTER) n = Math.max(Math.trunc(input.targetHp / 4), n)
  return { damage: n, ledgerAmount }
}

/** 차기 배수 — command8.c:1286. */
const KICK_MULTIPLIER = 8

/** 차기 피해 — `mdice(자기)*8`(command8.c:1286). 무기·힘 무관. */
export function kickDamage(rng: CombatRng, selfDice: DiceSpec): number {
  return mdice(selfDice, rng) * KICK_MULTIPLIER
}

/** 운영진 초과 대상 피해 1 — `if(crt_ptr->class > CARETAKER) n = 1`(command7.c:500, command8.c:661·1291). */
export function capCaretakerTarget(n: number, targetClass: number): number {
  return targetClass > CARETAKER ? 1 : n
}

/** 교란 혼동 지속(초) — 권법가 `mrand(6,9)`, 그 외 `mrand(6,12)`(command8.c:448-451). */
export function circleDuration(rng: CombatRng, attackerClass: number): number {
  return attackerClass === BARBARIAN ? rng(6, 9) : rng(6, 12)
}

/** 맹공 명중 혼동 지속(초) — `mrand(5,8)`(command8.c:632). */
export function bashBefuddleDuration(rng: CombatRng): number {
  return rng(5, 8)
}

/** 기습 대기(초) — `dexterity > 18 ? 1 : 2`(command7.c:435-438). */
export function backstabInterval(dexterity: number): number {
  return dexterity > 18 ? 1 : 2
}
/** 기습 빗맞음 대기 배수 — `interval *= 3`(command7.c:519). */
export const BACKSTAB_MISS_MULTIPLIER = 3
/** 교란 성공 대기 — command8.c:463. */
export const CIRCLE_INTERVAL_SUCCESS = 2
/** 교란 실패 대기 — command8.c:470. */
export const CIRCLE_INTERVAL_FAIL = 3
/** 맹공 대기 — command8.c:576·671. */
export const BASH_INTERVAL = 1
/** 차기 대기(LT_KICK) — command8.c:1241. */
export const KICK_INTERVAL = 2
/** 차기 명중 대기(LT_KICK) — command8.c:1304. */
export const KICK_HIT_INTERVAL = 3
