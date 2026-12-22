import { describe, it, expect, vi } from 'vitest'
import { characterSchema, StatIndex, type Character, type StatUpgradeTarget } from 'shared'
import { CARETAKER, INVINCIBLE, SUB_DM } from '../combat/constants.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import type { WorldMrand } from '../world/worldRng.js'
import { applyStatUpgrade, judgeStatUpgrade, type StatUpgradeJudgement } from './statUpgrade.js'

/**
 * 향상 순수 규칙 — 원본 `buy_states`(command11.c:942-1105) 줄 번호 대조 표(스펙 §3.10 U1~U12)와 경계.
 *
 * 행 이름의 `:줄`은 command11.c 줄이다. 다층 판정이라 각 거부 행은 앞선 판정을 모두 통과하는 입력으로 짠다.
 */

const NOW = 7000
const FLOOR = 100_000_000
const UNIT = 1_000_000

/** 아무 판정에도 걸리지 않는 초인 — 1억 초과 경험치 5백만(units 5), 금화 1억. */
function caretaker(overrides: Partial<Character> = {}): Character {
  return makeCharacter({
    class: CARETAKER,
    level: 127,
    experience: FLOOR + 5 * UNIT,
    gold: 100 * UNIT,
    stats: [20, 21, 22, 23, 24],
    hpCurrent: 42,
    mpCurrent: 15,
    ...overrides,
  })
}

const UP_DMG_ACTIVE = { upDmg: { until: NOW, readyAt: NOW + 1000 } }
const UP_DMG_EXPIRED = { upDmg: { until: NOW - 1, readyAt: NOW + 1000 } }
const POWER_ACTIVE = { selfBuffs: { power: { until: NOW, readyAt: NOW + 1000 } } }
const POWER_EXPIRED = { selfBuffs: { power: { until: NOW - 1, readyAt: NOW + 1000 } } }

type Verdict = StatUpgradeJudgement
type RejectReason = Extract<Verdict, { ok: false }>['reason']
const reject = (reason: RejectReason): Verdict => ({ ok: false, reason })
const vital = (kind: 'hp' | 'mp', units: number): Verdict => ({
  ok: true,
  kind: 'vital',
  vital: kind,
  units,
})
const stat = (index: 0 | 1 | 2 | 3 | 4): Verdict => ({ ok: true, kind: 'stat', index })

/** 판정을 통과시켜 적용한다(핸들러와 같은 순서). */
function upgrade(char: Character, target: StatUpgradeTarget, mrand: WorldMrand): Character {
  const verdict = judgeStatUpgrade(char, target, NOW)
  if (!verdict.ok) throw new Error(`통과해야 하는 입력이 거부됐다: ${verdict.reason}`)
  return applyStatUpgrade(char, verdict, mrand, NOW)
}

type Row = readonly [string, Partial<Character>, StatUpgradeTarget | undefined, Verdict]

const JUDGE_ROWS: readonly Row[] = [
  // U1 — 직업이 인자 유무보다 먼저다
  [':951 U1 무적·인자 없음', { class: INVINCIBLE }, undefined, reject('not-caretaker')],
  [':951 U1 무적·체력', { class: INVINCIBLE }, 'hp', reject('not-caretaker')],
  [':951 U1 운영자·인자 없음', { class: SUB_DM }, undefined, reject('not-caretaker')],
  [':951 U1 운영자·체력', { class: SUB_DM }, 'hp', reject('not-caretaker')],
  // U2 — 인자 유무가 경험치보다 먼저다
  [':956 U2 인자 없음·경험치 0', { experience: 0 }, undefined, reject('missing-target')],
  // U3
  [':961 U3 경험치 0', { experience: 0 }, 'hp', reject('insufficient-exp')],
  [':961 U3 경험치 100,999,999', { experience: 100_999_999 }, 'hp', reject('insufficient-exp')],
  [':961 U3 경험치 101,000,000', { experience: 101_000_000 }, 'hp', vital('hp', 1)],
  [':961 U3 금화도 부족', { experience: 0, gold: 0 }, 'hp', reject('insufficient-exp')],
  // U4 — 대상과 무관하게 units·1e6을 가져야 한다
  ...(['hp', 'mp', 'strength', 'unknown'] as const).map((target): Row => [
    `:968 U4 units 50·금화 49,999,999·${target}`,
    { experience: 150_000_000, gold: 49_999_999 },
    target,
    reject('insufficient-gold'),
  ]),
  // U4가 대상별 판정(U5·U7·U9·U10)보다 먼저다
  [
    ':968 U4 금화 0·최대 체력 2000',
    { gold: 0, hpMaxBonus: 1200 },
    'hp',
    reject('insufficient-gold'),
  ],
  [
    ':968 U4 금화 0·최대 도력 2000',
    { gold: 0, mpMaxBonus: 1400 },
    'mp',
    reject('insufficient-gold'),
  ],
  [
    ':968 U4 금화 0·경험치 101,999,999',
    { gold: 0, experience: 101_999_999 },
    'strength',
    reject('insufficient-gold'),
  ],
  [
    ':968 U4 금화 0·힘 45',
    { gold: 0, stats: [45, 21, 22, 23, 24] },
    'strength',
    reject('insufficient-gold'),
  ],
  [
    ':968 U4 units 50·금화 50,000,000',
    { experience: 150_000_000, gold: 50_000_000 },
    'hp',
    vital('hp', 50),
  ],
  // U5
  [':973 U5 최대 체력 1999', { hpMaxBonus: 1199 }, 'hp', vital('hp', 5)],
  [':973 U5 최대 체력 2000', { hpMaxBonus: 1200 }, 'hp', reject('hp-capped')],
  [
    ':973 U5 최대 체력 1900 + 잠력격발',
    { hpMaxBonus: 1100, ...UP_DMG_ACTIVE },
    'hp',
    reject('hp-capped'),
  ],
  [
    ':973 U5 최대 체력 1900 + 만료된 잠력격발',
    { hpMaxBonus: 1100, ...UP_DMG_EXPIRED },
    'hp',
    vital('hp', 5),
  ],
  [':973 U5 레벨 128은 상한이 없다', { hpMaxBonus: 1200, level: 128 }, 'hp', vital('hp', 5)],
  [':973 U5 도력 가산분은 보지 않는다', { mpMaxBonus: 1400 }, 'hp', vital('hp', 5)],
  // U7
  [':993 U7 최대 도력 1999', { mpMaxBonus: 1399 }, 'mp', vital('mp', 5)],
  [':993 U7 최대 도력 2000', { mpMaxBonus: 1400 }, 'mp', reject('mp-capped')],
  [
    ':993 U7 최대 도력 1900 + 잠력격발',
    { mpMaxBonus: 1300, ...UP_DMG_ACTIVE },
    'mp',
    reject('mp-capped'),
  ],
  [':993 U7 레벨 128은 상한이 없다', { mpMaxBonus: 1400, level: 128 }, 'mp', vital('mp', 5)],
  [':993 U7 체력 가산분은 보지 않는다', { hpMaxBonus: 1200 }, 'mp', vital('mp', 5)],
  // U9 — 능력치 상한보다 먼저다
  [
    ':1012 U9 경험치 101,999,999',
    { experience: 101_999_999 },
    'strength',
    reject('stat-insufficient-exp'),
  ],
  [
    ':1012 U9 경험치 101,999,999·힘 45',
    { experience: 101_999_999, stats: [45, 21, 22, 23, 24] },
    'strength',
    reject('stat-insufficient-exp'),
  ],
  [':1012 U9 경험치 102,000,000', { experience: 102_000_000 }, 'strength', stat(0)],
  // U10
  [':1017 U10 힘 44', { stats: [44, 21, 22, 23, 24] }, 'strength', stat(0)],
  [':1017 U10 힘 45', { stats: [45, 21, 22, 23, 24] }, 'strength', reject('stat-capped')],
  [
    ':1017 U10 힘 42 + 기공집결',
    { stats: [42, 21, 22, 23, 24], ...POWER_ACTIVE },
    'strength',
    reject('stat-capped'),
  ],
  [
    ':1017 U10 힘 42 + 만료된 기공집결',
    { stats: [42, 21, 22, 23, 24], ...POWER_EXPIRED },
    'strength',
    stat(0),
  ],
  [':1017 U10 민첩 45', { stats: [20, 45, 22, 23, 24] }, 'dexterity', reject('stat-capped')],
  [':1017 U10 맷집 45', { stats: [20, 21, 45, 23, 24] }, 'constitution', reject('stat-capped')],
  [':1017 U10 지식 45', { stats: [20, 21, 22, 45, 24] }, 'intelligence', reject('stat-capped')],
  [':1017 U10 신앙심 45', { stats: [20, 21, 22, 23, 45] }, 'piety', reject('stat-capped')],
  [':1017 U10 다른 능력치 45는 무관', { stats: [20, 45, 45, 45, 45] }, 'strength', stat(0)],
  // U12 — U3·U4 뒤
  [':1094 U12 경험치 부족', { experience: 100_999_999 }, 'unknown', reject('insufficient-exp')],
  [':1094 U12 금화 부족', { gold: 4_999_999 }, 'unknown', reject('insufficient-gold')],
  [':1094 U12 비용 충분', {}, 'unknown', reject('unknown-target')],
]

describe('judgeStatUpgrade — command11.c 대조 표', () => {
  it.each(JUDGE_ROWS)('%s', (_name, overrides, target, expected) => {
    expect(judgeStatUpgrade(caretaker(overrides), target, NOW)).toEqual(expected)
  })
})

/** 체력·도력 대칭 — U6(:978)과 U8(:998). */
const VITALS = [
  {
    row: ':978 U6 체력',
    target: 'hp',
    bonus: 'hpMaxBonus',
    current: 'hpCurrent',
    base: 800,
    otherBonus: 'mpMaxBonus',
    otherCurrent: 'mpCurrent',
  },
  {
    row: ':998 U8 도력',
    target: 'mp',
    bonus: 'mpMaxBonus',
    current: 'mpCurrent',
    base: 600,
    otherBonus: 'hpMaxBonus',
    otherCurrent: 'hpCurrent',
  },
] as const

const GAINS = [
  [1, 0, 2],
  [2, 0, 5],
  [50, 0, 149],
  [1, 3, 5],
  [2, 3, 11],
  [50, 3, 299],
] as const

describe.each(VITALS)('applyStatUpgrade — $row 구입', (v) => {
  it.each(GAINS)('units %i·굴림 전부 %i → 증가 %i', (units, roll, gain) => {
    const mrand = vi.fn<WorldMrand>(() => roll)
    const char = caretaker({ experience: FLOOR + units * UNIT + 123, gold: units * UNIT })

    const next = upgrade(char, v.target, mrand)

    expect(next.experience).toBe(FLOOR + 123)
    expect(next.gold).toBe(0)
    expect(next[v.bonus]).toBe(gain)
    expect(next[v.current]).toBe(v.base + gain)
    expect(next[v.otherCurrent]).toBe(char[v.otherCurrent])
    expect(next).not.toHaveProperty(v.otherBonus)
    expect(mrand.mock.calls).toEqual(Array.from({ length: units }, () => [0, 3]))
    expect(characterSchema.safeParse(next).success).toBe(true)
  })

  it('굴림마다 다른 값을 순서대로 하나씩 더한다', () => {
    const rolls = [3, 0, 2]
    const mrand = vi.fn<WorldMrand>(() => rolls.shift() ?? 0)

    const next = upgrade(caretaker({ experience: FLOOR + 3 * UNIT }), v.target, mrand)

    // 2·3 − 1 + (4 + 1 + 3)
    expect(next[v.bonus]).toBe(13)
  })

  it('잠력격발 중이면 현재치는 +100을 포함한 새 유효 최대치다', () => {
    const next = upgrade(
      caretaker({ experience: FLOOR + UNIT, ...UP_DMG_ACTIVE }),
      v.target,
      () => 0,
    )

    expect(next[v.bonus]).toBe(2)
    expect(next[v.current]).toBe(v.base + 2 + 100)
  })

  it('이미 있는 가산분에 쌓고 2000을 넘어도 자르지 않는다', () => {
    const start = 1999 - v.base
    const next = upgrade(caretaker({ [v.bonus]: start }), v.target, () => 3)

    expect(next[v.bonus]).toBe(start + 29)
    expect(next[v.current]).toBe(1999 + 29)
  })

  it('가산분 키 부재와 0의 결과가 같다', () => {
    expect(upgrade(caretaker({ [v.bonus]: 0 }), v.target, () => 1)).toEqual(
      upgrade(caretaker(), v.target, () => 1),
    )
  })
})

const STATS = ['strength', 'dexterity', 'constitution', 'intelligence', 'piety'] as const

describe.each(STATS)('applyStatUpgrade — :1021 U11 %s', (target) => {
  it.each([
    [1, { hpMaxBonus: 14, mpMaxBonus: 20 }],
    [0, { hpMaxBonus: 10, mpMaxBonus: 23 }],
  ])('mrand(0,1) = %i', (roll, bonuses) => {
    const mrand = vi.fn<WorldMrand>(() => roll)
    const char = caretaker({ hpMaxBonus: 10, mpMaxBonus: 20 })
    const before = structuredClone(char)
    const stats: Character['stats'] = [...char.stats]
    stats[StatIndex[target]] += 1

    const next = upgrade(char, target, mrand)

    // 바뀌는 것은 비용·그 능력치·가산분 하나뿐이다(현재치는 채우지 않는다)
    expect(next).toEqual({
      ...before,
      experience: before.experience - 2_000_000,
      gold: before.gold - 1_000_000,
      stats,
      ...bonuses,
    })
    expect(mrand.mock.calls).toEqual([[0, 1]])
    expect(char).toEqual(before)
  })
})

describe('applyStatUpgrade — :1021 U11 경계', () => {
  it('경험치 정확히 1억 2백만이면 1억이 남고, 금화는 백만만 든다', () => {
    const next = upgrade(
      caretaker({ experience: FLOOR + 2 * UNIT, gold: 2 * UNIT }),
      'strength',
      () => 1,
    )

    expect(next.experience).toBe(FLOOR)
    expect(next.gold).toBe(UNIT)
    expect(next.hpMaxBonus).toBe(4)
    expect(next).not.toHaveProperty('mpMaxBonus')
  })

  it('활성 기술의 가산은 저장 능력치에 섞이지 않는다', () => {
    const next = upgrade(
      caretaker({ stats: [41, 21, 22, 23, 24], ...POWER_ACTIVE }),
      'strength',
      () => 0,
    )

    expect(next.stats).toEqual([42, 21, 22, 23, 24])
    expect(next.mpMaxBonus).toBe(3)
  })
})
