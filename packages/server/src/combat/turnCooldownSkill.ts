import { bonusOf } from 'shared'
import type { CombatRng } from './dice.js'
import { dice } from './dice.js'
import { ASSASSIN, CLERIC, INVINCIBLE, MAGE, PALADIN, RANGER } from './constants.js'
import { circleLevel, rollSkillChance } from './meleeSkill.js'
import type { PlayerCombatState } from './playerState.js'

/**
 * 직업 대기 공유 기술(혈도봉쇄·독살포·방혼술·흡성대법) 순수 규칙.
 *
 * | 기술 | 원본 | 허용 클래스 | 대기(LT_TURNS) | 성공률 기술 항 |
 * |---|---|---|---|---|
 * | 혈도봉쇄 `magic_stop` | command7.c:1203-1304 | 포졸 | 20(:1253) | `bonus[민첩]*6`, 상한 뒤 포졸 +10(:1257) |
 * | 독살포 `poison_mon` | command7.c:1308-1411 | 자객 | 15(:1360) | `bonus[민첩]*6` |
 * | 방혼술 `turn` | magic3.c:155-274 | 불제자·무사 | 30(:223) | `bonus[신앙심]*5 + (무사 15, 그 외 25)` |
 * | 흡성대법 `absorb` | magic3.c:283-398 | 도술사 | 30(:344) | `bonus[지식]*5` |
 *
 * - 성공률은 `min(80, (c(나) − c(대상))*20 + 기술 항)`, 하한 없음. `c(x) = trunc((x+3)/4)`.
 *   모든 `/`는 C 정수 나눗셈 = `Math.trunc`. 능력치는 전투상태의 유효값(D4).
 * - 혈도봉쇄의 포졸 +10은 스펙 §1.1.1에 빠진 원본 줄(command7.c:1257)이다. 상한 뒤에 더하므로 최대 90이고,
 *   급소 판정(:1273)에도 같은 값을 쓴다.
 * - 굴림 순서(원본): 혈도봉쇄 `1d100 → (성공) mrand(25,100) → dice(2,6)`, 독살포 `1d100 → (성공)
 *   mrand(10,100) → dice(2,6)`, 방혼술 `1d100 → (성공) 1d100`, 흡성대법 `1d100`. 혈도봉쇄·독살포의 처치
 *   갈래는 return하지 않아(command7.c:1281-1286·1388-1393) 성공이면 지속 굴림까지 늘 소비한다.
 *   지속 굴림 값은 대상 LT_SPELL에만 쓰였고 원본에서 읽는 곳이 없어 버린다(D5).
 * - 원장은 모두 차감 전 `min(hpcur, dmg)`다(D6 — 독살포 원본의 차감 뒤 식을 고친다). 방혼술 소멸은
 *   피해·원장 모두 hpcur로 보고해 같은 사망 경로를 타게 한다.
 * - 대상 hpcur < 1(사망 취소 상태)이면 굴림 없이 `resisted`(D10).
 * - pure-report: 대상·본인을 바꾸지 않고 결과만 보고한다(`magic/debuffEffects.ts` 선례). MPOISN·본인
 *   HP/MP·원장·피해 적용은 핸들러가 한다.
 */

/** 기술 키 — 원본 함수 이름. */
export const TURN_COOLDOWN_SKILLS = ['magic_stop', 'poison_mon', 'turn', 'absorb'] as const
export type TurnCooldownSkill = (typeof TURN_COOLDOWN_SKILLS)[number]

/** 기술 규칙 — 허용 클래스(`class >= INVINCIBLE`은 별도 허용)·LT_TURNS 간격(초)·대상 언데드 필요 여부. */
export interface TurnCooldownSkillRule {
  readonly classes: readonly number[]
  readonly interval: number
  readonly requiresUndead: boolean
}

export const TURN_COOLDOWN_SKILL_RULES: Readonly<Record<TurnCooldownSkill, TurnCooldownSkillRule>> =
  {
    // command7.c:1218·1253
    magic_stop: { classes: [RANGER], interval: 20, requiresUndead: false },
    // command7.c:1323·1360
    poison_mon: { classes: [ASSASSIN], interval: 15, requiresUndead: false },
    // magic3.c:173·189·223
    turn: { classes: [CLERIC, PALADIN], interval: 30, requiresUndead: true },
    // magic3.c:301·344
    absorb: { classes: [MAGE], interval: 30, requiresUndead: false },
  }

/** 클래스 자격 — 허용 클래스이거나 `class >= INVINCIBLE`. */
export function canUseTurnCooldownSkill(skill: TurnCooldownSkill, cls: number): boolean {
  return TURN_COOLDOWN_SKILL_RULES[skill].classes.includes(cls) || cls >= INVINCIBLE
}

/** 성공률 입력 — 공격자. 능력치는 전투상태 유효값(신원법·참선·활보법 가산 반영, D4). */
export type TurnCooldownAttacker = Pick<
  PlayerCombatState,
  'level' | 'class' | 'dexterity' | 'piety' | 'effectiveIntelligence'
>

/** 판정 입력 — 대상 몬스터. `undead`는 MUNDED(흡성대법 반동 판정). */
export interface TurnCooldownTarget {
  readonly level: number
  readonly hpCurrent: number
  readonly hpMax: number
  readonly undead: boolean
}

/** 성공률 상한 — command7.c:1256·1363, magic3.c:227·348. */
const CHANCE_CAP = 80

/** 상한 단계 `MIN(chance, 80)`. 하한은 없다(레벨 차가 크면 음수 그대로). */
export function capTurnCooldownChance(raw: number): number {
  return Math.min(CHANCE_CAP, raw)
}

/** 기술 항 — 기술별 능력치 보너스와 상수. */
function skillTerm(skill: TurnCooldownSkill, a: TurnCooldownAttacker): number {
  switch (skill) {
    case 'magic_stop':
    case 'poison_mon':
      return bonusOf(a.dexterity) * 6
    case 'turn':
      return bonusOf(a.piety) * 5 + (a.class === PALADIN ? 15 : 25)
    case 'absorb':
      return bonusOf(a.effectiveIntelligence) * 5
  }
}

/** 성공률 — `min(80, Δc*20 + 기술 항)`, 혈도봉쇄·포졸은 그 뒤 +10(command7.c:1257). */
export function turnCooldownChance(
  skill: TurnCooldownSkill,
  a: TurnCooldownAttacker,
  targetLevel: number,
): number {
  const raw = (circleLevel(a.level) - circleLevel(targetLevel)) * 20 + skillTerm(skill, a)
  const capped = capTurnCooldownChance(raw)
  return skill === 'magic_stop' && a.class === RANGER ? capped + 10 : capped
}

/**
 * 결과 갈래 — 혈도봉쇄·독살포 {resisted, applied, damaged}, 방혼술 {resisted, damaged, destroyed},
 * 흡성대법 {resisted, damaged, backlash}.
 */
export type TurnCooldownOutcome = 'resisted' | 'applied' | 'damaged' | 'destroyed' | 'backlash'

/** 피해 보고 — `amount`는 대상 hp 차감량, `ledger`는 원장(차감 전 `min(hpcur, amount)`). */
export interface TurnCooldownDamage {
  readonly amount: number
  readonly ledger: number
}

export interface TurnCooldownResolution {
  readonly outcome: TurnCooldownOutcome
  readonly damage?: TurnCooldownDamage
  /** 흡성대법 본인 HP 증가량 `max(1, dmg)` — 최대치 상한 없음(D7, magic3.c:379-382). */
  readonly selfHpGain?: number
  /** 흡성대법 언데드 반동 — 본인 MP 0(magic3.c:370). */
  readonly drainSelfMp?: true
  /** 독살포 성공 — 대상 MPOISN(command7.c:1379). */
  readonly poison?: true
}

export interface TurnCooldownInput {
  readonly skill: TurnCooldownSkill
  readonly attacker: TurnCooldownAttacker
  readonly target: TurnCooldownTarget
}

const RESISTED: TurnCooldownResolution = { outcome: 'resisted' }

/** 차감 전 원장 `min(hpcur, amount)`. */
function damageOf(hpCurrent: number, amount: number): TurnCooldownDamage {
  return { amount, ledger: Math.min(hpCurrent, amount) }
}

/** 혈도봉쇄·독살포 지속 굴림 `dice(2,6,0)` — 값은 버린다(D5, command7.c:1291·1398). */
function consumeDurationRolls(rng: CombatRng): void {
  dice(2, 6, 0, rng)
}

/** 혈도봉쇄 성공 뒤 — 급소 `mrand(25,100) <= chance`면 `trunc(hp/2)`(command7.c:1273-1274). */
function resolveMagicStop(
  rng: CombatRng,
  chance: number,
  t: TurnCooldownTarget,
): TurnCooldownResolution {
  const vital = rng(25, 100) <= chance
  consumeDurationRolls(rng)
  if (!vital) return { outcome: 'applied' }
  return { outcome: 'damaged', damage: damageOf(t.hpCurrent, Math.trunc(t.hpCurrent / 2)) }
}

/** 독살포 성공 뒤 — 피해 `mrand(10,100) <= chance`면 `trunc(hpmax/3)`(command7.c:1380-1381). */
function resolvePoison(
  rng: CombatRng,
  chance: number,
  t: TurnCooldownTarget,
): TurnCooldownResolution {
  const hurt = rng(10, 100) <= chance
  consumeDurationRolls(rng)
  if (!hurt) return { outcome: 'applied', poison: true }
  return {
    outcome: 'damaged',
    poison: true,
    damage: damageOf(t.hpCurrent, Math.trunc(t.hpMax / 3)),
  }
}

/** 방혼술 성공 뒤 — `1d100 > 90 − bonus[신앙심]`이면 소멸, 아니면 `max(1, trunc(hp/2))`(magic3.c:239-251). */
function resolveTurn(
  rng: CombatRng,
  a: TurnCooldownAttacker,
  t: TurnCooldownTarget,
): TurnCooldownResolution {
  if (rng(1, 100) > 90 - bonusOf(a.piety)) {
    return { outcome: 'destroyed', damage: damageOf(t.hpCurrent, t.hpCurrent) }
  }
  return {
    outcome: 'damaged',
    damage: damageOf(t.hpCurrent, Math.max(1, Math.trunc(t.hpCurrent / 2))),
  }
}

/** 흡성대법 성공 뒤 — 언데드면 반동, 아니면 `trunc((행위자 레벨+73)/4)*10`(magic3.c:367-379). */
function resolveAbsorb(a: TurnCooldownAttacker, t: TurnCooldownTarget): TurnCooldownResolution {
  if (t.undead) return { outcome: 'backlash', drainSelfMp: true }
  const amount = Math.trunc((a.level + 73) / 4) * 10
  return {
    outcome: 'damaged',
    damage: damageOf(t.hpCurrent, amount),
    selfHpGain: Math.max(1, amount),
  }
}

/**
 * 한 기술의 굴림과 결과 — 대기 소모 뒤 호출한다. 대상 hpcur < 1이면 굴리지 않는다(D10).
 * 첫 굴림 `mrand(1,100) > chance`면 실패(command7.c:1258·1364, magic3.c:229·350).
 */
export function resolveTurnCooldownSkill(
  rng: CombatRng,
  input: TurnCooldownInput,
): TurnCooldownResolution {
  const { skill, attacker, target } = input
  if (target.hpCurrent < 1) return RESISTED
  const chance = turnCooldownChance(skill, attacker, target.level)
  if (!rollSkillChance(rng, chance)) return RESISTED
  switch (skill) {
    case 'magic_stop':
      return resolveMagicStop(rng, chance, target)
    case 'poison_mon':
      return resolvePoison(rng, chance, target)
    case 'turn':
      return resolveTurn(rng, attacker, target)
    case 'absorb':
      return resolveAbsorb(attacker, target)
  }
}
