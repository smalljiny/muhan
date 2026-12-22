import {
  effectiveStatsAt,
  resolveEffectiveHpMax,
  resolveEffectiveMpMax,
  StatIndex,
  type Character,
  type StatUpgradeTarget,
} from 'shared'
import { CARETAKER } from '../combat/constants.js'
import type { WorldMrand } from '../world/worldRng.js'

/**
 * progression/statUpgrade — `향상` 판정과 적용 순수 규칙(stat-upgrade-purchase 스펙 §3.4).
 *
 * 원본 `buy_states`(command11.c:942-1105)를 옮긴다. 원본이 저장 `hpmax`·`mpmax`에 더하는 양은 초인 최대치
 * 가산분(`hpMaxBonus`·`mpMaxBonus`)에 쌓는다. 입력을 바꾸지 않고 새 Character를 돌려준다. 마킹·라이브
 * register·공지는 핸들러가 한다.
 *
 * 성공 뒤 주사위 대입(`ndice`·`sdice`·`pdice` = 4)은 저장 필드가 없어 옮기지 않는다(D9). 원본도 승급 때 이미
 * 4·4·4라 값이 그대로다. 포트 초인의 맨손 주사위는 `class_stats`의 5·5·5이고, 이는 향상과 무관한 기존 차이다.
 */

/** 구입에 쓸 수 없는 경험치 바닥 — 이를 넘는 몫만 쓴다. */
export const STAT_UPGRADE_EXP_FLOOR = 100_000_000
/** 체력·도력 구입 한 단위의 경험치·금화. */
export const STAT_UPGRADE_UNIT = 1_000_000
/** 체력·도력 구입을 막는 유효 최대치. */
export const STAT_UPGRADE_VITAL_CAP = 2000
/** 이 레벨부터는 최대치 상한을 보지 않는다. 포트 초인은 레벨 127 고정이라 늘 상한을 본다. */
export const STAT_UPGRADE_VITAL_CAP_LEVEL = 128
/** 유효 능력치가 이보다 크면 더 올릴 수 없다. */
export const STAT_UPGRADE_STAT_CAP = 44
/** 능력치 1의 경험치 비용. */
export const STAT_UPGRADE_STAT_EXP_COST = 2_000_000
/** 능력치 1의 금화 비용. */
export const STAT_UPGRADE_STAT_GOLD_COST = 1_000_000
/** 능력치 구입에 딸려 오르는 최대 체력(`mrand(0,1)`이 1일 때). */
export const STAT_UPGRADE_STAT_HP = 4
/** 능력치 구입에 딸려 오르는 최대 도력(`mrand(0,1)`이 0일 때). */
export const STAT_UPGRADE_STAT_MP = 3

type StatTarget = keyof typeof StatIndex

/** 향상 판정 결과. 거부는 원본 판정 단계의 사유, 통과는 적용할 구입이다(`units`는 원본 `amt`). */
export type StatUpgradeJudgement =
  | {
      ok: false
      reason:
        | 'not-caretaker'
        | 'missing-target'
        | 'insufficient-exp'
        | 'insufficient-gold'
        | 'hp-capped'
        | 'mp-capped'
        | 'stat-insufficient-exp'
        | 'stat-capped'
        | 'unknown-target'
    }
  | { ok: true; kind: 'vital'; vital: 'hp' | 'mp'; units: number }
  | { ok: true; kind: 'stat'; index: (typeof StatIndex)[StatTarget] }

type AcceptedStatUpgrade = Extract<StatUpgradeJudgement, { ok: true }>

/**
 * 향상 판정 — 원본 순서 직업 → 인자 유무 → 경험치 → 금화 → 대상별 판정. 굴림을 부르지 않는다.
 *
 * 최대치 상한은 유효 최대치(잠력격발 +100 포함), 능력치 상한은 유효 능력치(자기 강화 기술 포함)로 본다 —
 * 원본은 두 효과가 저장값을 직접 바꾼다(D5).
 */
export function judgeStatUpgrade(
  char: Character,
  target: StatUpgradeTarget | undefined,
  now: number,
): StatUpgradeJudgement {
  // command11.c:951-954
  if (char.class !== CARETAKER) return { ok: false, reason: 'not-caretaker' }
  // command11.c:956-959
  if (target === undefined) return { ok: false, reason: 'missing-target' }
  // command11.c:961-966 — C 정수 나눗셈(0 쪽 절단)
  const units = Math.trunc((char.experience - STAT_UPGRADE_EXP_FLOOR) / STAT_UPGRADE_UNIT)
  if (units < 1) return { ok: false, reason: 'insufficient-exp' }
  // command11.c:968-971 — 능력치·모르는 단어에도 적용한다
  if (char.gold < units * STAT_UPGRADE_UNIT) return { ok: false, reason: 'insufficient-gold' }

  const cappedLevel = char.level < STAT_UPGRADE_VITAL_CAP_LEVEL
  switch (target) {
    case 'hp': // command11.c:973-977
      return cappedLevel && resolveEffectiveHpMax(char, now) >= STAT_UPGRADE_VITAL_CAP
        ? { ok: false, reason: 'hp-capped' }
        : { ok: true, kind: 'vital', vital: 'hp', units }
    case 'mp': // command11.c:993-997
      return cappedLevel && resolveEffectiveMpMax(char, now) >= STAT_UPGRADE_VITAL_CAP
        ? { ok: false, reason: 'mp-capped' }
        : { ok: true, kind: 'vital', vital: 'mp', units }
    case 'unknown': // command11.c:1096-1099
      return { ok: false, reason: 'unknown-target' }
    default:
      return judgeStat(char, target, now)
  }
}

/** 능력치 다섯 갈래의 공통 판정(command11.c:1012-1019 외 4갈래) — 경험치가 상한보다 먼저다. */
function judgeStat(char: Character, target: StatTarget, now: number): StatUpgradeJudgement {
  if (char.experience - STAT_UPGRADE_EXP_FLOOR < STAT_UPGRADE_STAT_EXP_COST) {
    return { ok: false, reason: 'stat-insufficient-exp' }
  }
  const index = StatIndex[target]
  if (effectiveStatsAt(char, now)[index] > STAT_UPGRADE_STAT_CAP) {
    return { ok: false, reason: 'stat-capped' }
  }
  return { ok: true, kind: 'stat', index }
}

/** 통과한 판정을 적용한 새 문서를 돌려준다. `char`는 판정에 쓴 문서여야 한다. */
export function applyStatUpgrade(
  char: Character,
  judgement: AcceptedStatUpgrade,
  mrand: WorldMrand,
  now: number,
): Character {
  return judgement.kind === 'vital'
    ? applyVital(char, judgement.vital, judgement.units, mrand, now)
    : applyStat(char, judgement.index, mrand)
}

/** 체력(command11.c:978-989)·도력(:998-1009) 구입 — 현재치는 새 유효 최대치로 채운다(D6). */
function applyVital(
  char: Character,
  vital: 'hp' | 'mp',
  units: number,
  mrand: WorldMrand,
  now: number,
): Character {
  let gain = 2 * units - 1
  for (let i = 0; i < units; i++) gain += mrand(0, 3) + 1
  const paid: Character = {
    ...char,
    experience: char.experience - units * STAT_UPGRADE_UNIT,
    gold: char.gold - units * STAT_UPGRADE_UNIT,
  }
  if (vital === 'hp') {
    const raised = { ...paid, hpMaxBonus: (char.hpMaxBonus ?? 0) + gain }
    return { ...raised, hpCurrent: resolveEffectiveHpMax(raised, now) }
  }
  const raised = { ...paid, mpMaxBonus: (char.mpMaxBonus ?? 0) + gain }
  return { ...raised, mpCurrent: resolveEffectiveMpMax(raised, now) }
}

/** 능력치 구입(command11.c:1020-1025 외 4갈래) — base 능력치를 1 올리고 현재치는 채우지 않는다. */
function applyStat(char: Character, index: 0 | 1 | 2 | 3 | 4, mrand: WorldMrand): Character {
  const stats: Character['stats'] = [...char.stats]
  stats[index] += 1
  const paid: Character = {
    ...char,
    experience: char.experience - STAT_UPGRADE_STAT_EXP_COST,
    gold: char.gold - STAT_UPGRADE_STAT_GOLD_COST,
    stats,
  }
  return mrand(0, 1) !== 0
    ? { ...paid, hpMaxBonus: (char.hpMaxBonus ?? 0) + STAT_UPGRADE_STAT_HP }
    : { ...paid, mpMaxBonus: (char.mpMaxBonus ?? 0) + STAT_UPGRADE_STAT_MP }
}
