import type { Character } from '../schema/character.js'
import { effectiveStat, type StatModifier } from '../stats/effectiveStat.js'
import { StatIndex, type StatKey } from '../stats/tables.js'
import { upDmgEffectOff, type TimedSkillOff } from './upDmg.js'

/**
 * progression/selfBuffs — 직업 자기 강화 기술 다섯 개(활보법 `haste`·신원법 `pray`·기공집결 `power`·
 * 살기충전 `accurate`·참선 `meditate`, 오라클 `command9.c`)의 규칙 표·활성 판정·지속 식·유효 능력치.
 * shared와 server(명령·투영·만료 정리)가 함께 읽는다.
 *
 * 영속 필드 `selfBuffs[skill]: { until, readyAt }`(`schema/character.ts`)에서 효과를 **투영**으로
 * 파생한다(D3) — 영속 `stats`는 base만 담고, 활성 기술의 가산은 읽을 때 더한다. 활성 판정은
 * `isSelfBuffActive` 하나뿐이며, 정리 전 만료값(`until != null && until < now`)은 비활성으로 읽는다.
 *
 * 표시 문구는 이 표에 두지 않는다 — 거부 문구는 server, 결과·관찰·만료 문구는 client가 가진다
 * (잠력격발 선례, 구현 계획 "스펙과 다르게 정한 점").
 */

/** 다섯 기술 키 — 원본 함수 이름. */
export const SELF_BUFF_SKILLS = ['haste', 'pray', 'power', 'accurate', 'meditate'] as const

export type SelfBuffSkill = (typeof SELF_BUFF_SKILLS)[number]

/** 기술 한 개의 규칙 — 다섯 함수가 같은 틀이라 차이만 담는다(D6). */
export interface SelfBuffRule {
  /** 허용 클래스 — mtype.h 클래스 인덱스(1 자객 … 8 도둑). 무적(9) 이상은 클래스와 무관하게 허용. */
  readonly classes: readonly number[]
  /** 성공률 `MIN(85, circle*20 + bonus[능력치])`의 능력치. */
  readonly chanceStat: StatKey
  /** 활성 동안 능력치 가산. 살기충전은 없다. */
  readonly statDelta?: { readonly stat: StatKey; readonly delta: number }
  /** 활성 동안 THAC0 가산. 살기충전만 있다. */
  readonly thacoDelta?: number
  /** 성공 시 재사용 대기(초) — 오라클 `t - ltime < 쿨다운`. */
  readonly cooldownSec: number
  /** 실패 시 재사용 대기(초) — 오라클 `ltime = t - 590` → 쿨다운 − 590(D8). */
  readonly failWaitSec: number
  /** 지속 식 `baseSec + perFiveCirclesSec * trunc(circle / 5)`. */
  readonly duration: { readonly baseSec: number; readonly perFiveCirclesSec: number }
}

/** 다섯 기술의 규칙 표 — 오라클 `command9.c` 판정 값의 단일 출처. */
export const SELF_BUFF_RULES: Readonly<Record<SelfBuffSkill, SelfBuffRule>> = {
  // 활보법 — RANGER(7), 민첩 +15, :111·:117·:123·:125-126·:132.
  haste: {
    classes: [7],
    chanceStat: 'dexterity',
    statDelta: { stat: 'dexterity', delta: 15 },
    cooldownSec: 600,
    failWaitSec: 10,
    duration: { baseSec: 120, perFiveCirclesSec: 60 },
  },
  // 신원법 — CLERIC(3)·PALADIN(6), 신앙심 +5, 지속 300 고정, :170·:176·:182·:184·:190.
  pray: {
    classes: [3, 6],
    chanceStat: 'piety',
    statDelta: { stat: 'piety', delta: 5 },
    cooldownSec: 600,
    failWaitSec: 10,
    duration: { baseSec: 300, perFiveCirclesSec: 0 },
  },
  // 기공집결 — FIGHTER(4), 힘 +3, :283·:289·:295·:297-298·:304.
  power: {
    classes: [4],
    chanceStat: 'dexterity',
    statDelta: { stat: 'strength', delta: 3 },
    cooldownSec: 600,
    failWaitSec: 10,
    duration: { baseSec: 120, perFiveCirclesSec: 60 },
  },
  // 살기충전 — ASSASSIN(1)·THIEF(8), THAC0 −3, :345·:351·:357·:359-360·:366.
  accurate: {
    classes: [1, 8],
    chanceStat: 'dexterity',
    thacoDelta: -3,
    cooldownSec: 700,
    failWaitSec: 110,
    duration: { baseSec: 150, perFiveCirclesSec: 60 },
  },
  // 참선 — PALADIN(6)·CLERIC(3), 지식 +3, :402·:408·:414·:416-417·:423.
  meditate: {
    classes: [6, 3],
    chanceStat: 'piety',
    statDelta: { stat: 'intelligence', delta: 3 },
    cooldownSec: 700,
    failWaitSec: 110,
    duration: { baseSec: 150, perFiveCirclesSec: 60 },
  },
}

/** 만료 정리 순서 — 원본 `update_ply`의 순서에서 잠력격발을 뺀 것. */
export const SELF_BUFF_EXPIRY_ORDER: readonly SelfBuffSkill[] = [
  'haste',
  'power',
  'accurate',
  'meditate',
  'pray',
]

/** 활성 판정·유효 능력치가 읽는 캐릭터 문서 부분. */
type SelfBuffHolder = Pick<Character, 'selfBuffs'>

/**
 * 기술 효과가 `now` 틱에 활성인가. `until`이 null이 아니고 `now <= until`이면 활성이다(D17 —
 * `isUpDmgActive`와 같다). 엔트리 부재·`selfBuffs` 부재·`until: null`은 비활성이다.
 */
export function isSelfBuffActive(
  character: SelfBuffHolder,
  skill: SelfBuffSkill,
  now: number,
): boolean {
  const until = character.selfBuffs?.[skill]?.until
  return until != null && now <= until
}

/** `now` 틱에 활성인 기술을 `SELF_BUFF_EXPIRY_ORDER` 순서로 돌려준다. */
export function activeSelfBuffs(character: SelfBuffHolder, now: number): SelfBuffSkill[] {
  return SELF_BUFF_EXPIRY_ORDER.filter((skill) => isSelfBuffActive(character, skill, now))
}

/**
 * 성공 시 효과 지속(초). `circle = trunc((level + 3) / 4)`(C 정수 나눗셈), 지속 =
 * `baseSec + perFiveCirclesSec * trunc(circle / 5)`. 신원법은 300 고정이다.
 */
export function selfBuffDuration(skill: SelfBuffSkill, level: number): number {
  const { baseSec, perFiveCirclesSec } = SELF_BUFF_RULES[skill].duration
  const circle = Math.trunc((level + 3) / 4)
  return baseSec + perFiveCirclesSec * Math.trunc(circle / 5)
}

/**
 * 기술 목록의 능력치 가산을 모디파이어로 만든다(source `selfBuff:<skill>`). 능력치 가산이 없는
 * 기술(살기충전)은 건너뛴다. 가산 값은 `SELF_BUFF_RULES`가 단일 출처다.
 */
export function selfBuffStatModifiers(skills: readonly SelfBuffSkill[]): readonly StatModifier[] {
  return skills.flatMap((skill) => {
    const statDelta = SELF_BUFF_RULES[skill].statDelta
    return statDelta == null
      ? []
      : [{ source: `selfBuff:${skill}`, stat: statDelta.stat, delta: statDelta.delta }]
  })
}

/**
 * `now` 틱의 유효 능력치 5-튜플 — base `stats`에 활성 기술의 가산을 stat별로 더한다(D3). 활성
 * 기술이 없어도 base와 같은 값의 **새** 튜플을 돌려준다. 입력은 변이하지 않는다.
 */
export function effectiveStatsAt(
  character: Pick<Character, 'stats' | 'selfBuffs'>,
  now: number,
): Character['stats'] {
  const stats: Character['stats'] = [...character.stats]
  // 핫패스 — 대부분의 캐릭터는 사용 이력이 없다. 할당 하나로 끝낸다.
  if (character.selfBuffs == null) return stats
  for (const modifier of selfBuffStatModifiers(activeSelfBuffs(character, now))) {
    const index = StatIndex[modifier.stat]
    stats[index] = effectiveStat(stats[index], [modifier])
  }
  return stats
}

/**
 * 효과만 끈 새 엔트리 — `until`만 null로 두고 `readyAt`은 입력 값을 유지한다(끄기는 키 삭제가 아니라
 * `until: null` 대입이다). 입력은 변이하지 않는다.
 */
export const selfBuffEffectOff: (entry: { readonly readyAt: number }) => TimedSkillOff =
  upDmgEffectOff
