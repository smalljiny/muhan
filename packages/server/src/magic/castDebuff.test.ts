import { readFileSync } from 'node:fs'
import { describe, it, expect } from 'vitest'
import { approve, goldenFixtureSchema, SPELL_NO, type CreatureInstance } from 'shared'
import type { CombatRng } from '../combat/dice.js'
import { seqRng } from '../combat/dice.testutil.js'
import { toCombatant } from '../combat/combatant.js'
import { DM, MAGE, SUB_DM } from '../combat/constants.js'
import {
  F_ISSET,
  F_SET,
  MBEFUD,
  MBLIND,
  MCHARM,
  MFEARS,
  MMALES,
  MNOCHA,
  MPERMT,
  MRBEFD,
  MRMAGI,
  MSILNC,
  MUNKIL,
} from '../world/hexFlags.js'
import { applyDebuffToCreature, castDebuff, type DebuffCastResult } from './castDebuff.js'
import { ITEM_DELIVERIES } from './castContext.js'
import type { DebuffEffectContext, DebuffOutcome } from './debuffEffects.js'
import { DEBUFF_CAST_RULES, type DebuffCastRule } from './debuffSpells.js'
import {
  makeCaster,
  makeCreatureTarget,
  makePlayerTarget,
  ZERO16,
} from './offensiveSpell.testutil.js'

/**
 * castDebuff·applyDebuffToCreature 단위 테스트(스펙 §3.5·§3.6, 계획 Story 2).
 *
 * - fixture approve: `debuff_cast.json`(shared 생성기의 오라클 독립 옮겨 적기) 24행을 SUT로 돌려
 *   결과 종류·남은 마나·굴림 소비 수·flag·dur·expLoss를 대조한다.
 * - 직접 케이스: pure-report(대상 불변), 혼동·실명의 비반탄, 핸들러 미등록 throw, 그리고 fixture가
 *   전부 intBonus 0이라 놓치는 지능 보너스 연결(spell_fail chance·dur 배수)을 오라클 식 손계산으로 고정한다.
 */

/** CAST 경로 시전 컨텍스트 — 기존 케이스는 모두 플레이어 시전(마나 차감) 경로다. */
function castCtx(rng: CombatRng): DebuffEffectContext {
  return { rng, delivery: 'cast' }
}

/** 굴림 소비 수를 세는 seqRng — 스크립트를 넘겨 호출하면 던진다. */
function countingRng(rolls: readonly number[]): { rng: CombatRng; consumed: () => number } {
  const inner = seqRng(rolls)
  let count = 0
  return {
    rng: (min, max) => {
      count += 1
      return inner(min, max)
    },
    consumed: () => count,
  }
}

function ruleOf(spellNo: number): DebuffCastRule {
  const rule = DEBUFF_CAST_RULES.get(spellNo)
  if (rule === undefined) throw new Error(`디버프 주문 아님: ${spellNo}`)
  return rule
}

/** fixture 주문 이름 → 주문번호. */
const SPELL_BY_NAME: Readonly<Record<string, number>> = {
  befuddle: SPELL_NO.SBEFUD,
  blind: SPELL_NO.SBLIND,
  fear: SPELL_NO.SFEARS,
  silence: SPELL_NO.SSILNC,
  charm: SPELL_NO.SCHARM,
  drainExp: SPELL_NO.SDREXP,
}

interface FixtureInput {
  readonly spell: string
  readonly caster: { class: number; level: number; intBonus: number; mpCurrent: number }
  readonly target: {
    level: number
    experience: number
    mrmagi: boolean
    mrbefd: boolean
    mpermt: boolean
    mnocha: boolean
  }
  readonly rolls: readonly number[]
}

/** 대상 비트 목록을 hex flags로 세팅한다. */
function flagsWith(bits: readonly number[]): string {
  return bits.reduce((hex, bit) => F_SET(hex, bit), ZERO16)
}

function fixtureTarget(t: FixtureInput['target']): CreatureInstance {
  const bits = [
    ...(t.mrmagi ? [MRMAGI] : []),
    ...(t.mrbefd ? [MRBEFD] : []),
    ...(t.mpermt ? [MPERMT] : []),
    ...(t.mnocha ? [MNOCHA] : []),
  ]
  return makeCreatureTarget({ level: t.level, experience: t.experience, flags: flagsWith(bits) })
}

/** SUT 결과를 fixture expected 모양으로 펼친다 — 정의된 반영 필드만 싣는다. */
function toExpected(result: DebuffCastResult, mpAfter: number, rngConsumed: number): unknown {
  if (result.kind !== 'applied') return { kind: result.kind, mpAfter, rngConsumed }
  const { flag, dur, expLoss } = result.outcome
  return {
    kind: result.kind,
    mpAfter,
    rngConsumed,
    ...(flag !== undefined ? { flag } : {}),
    ...(dur !== undefined ? { dur } : {}),
    ...(expLoss !== undefined ? { expLoss } : {}),
  }
}

describe('체크인된 debuff_cast.json 골든 fixture', () => {
  // 크로스 패키지 읽기: fixture는 shared 소유, SUT castDebuff는 server 소유.
  const loadFixture = () => {
    const url = new URL('../../../shared/src/oracle/fixtures/debuff_cast.json', import.meta.url)
    const parsed: unknown = JSON.parse(readFileSync(url, 'utf8'))
    const result = goldenFixtureSchema.safeParse(parsed)
    expect(result.success).toBe(true)
    if (!result.success) throw new Error('debuff_cast.json 스키마 실패')
    return result.data as Parameters<typeof approve>[0]
  }

  it('manual 오라클이고 24행이다', () => {
    const fixture = loadFixture()
    expect(fixture.oracle.method).toBe('manual')
    expect(fixture.cases).toHaveLength(24)
  })

  it('approve가 castDebuff SUT로 전 케이스를 throw 없이 통과한다', () => {
    // anti-tautology: expected는 debuffCastFixture.ts의 독립 옮겨 적기, SUT는 castDebuff 구현.
    const fixture = loadFixture()
    const sut = (input: unknown): unknown => {
      const c = input as FixtureInput
      const spellNo = SPELL_BY_NAME[c.spell]
      if (spellNo === undefined) throw new Error(`fixture 주문 이름 미지원: ${c.spell}`)
      const caster = makeCaster({ ...c.caster })
      const { rng, consumed } = countingRng(c.rolls)
      const result = castDebuff(
        caster,
        ruleOf(spellNo),
        toCombatant(fixtureTarget(c.target)),
        castCtx(rng),
      )
      return toExpected(result, caster.mpCurrent, consumed())
    }
    expect(() => approve(fixture, sut)).not.toThrow()
  })
})

describe('castDebuff — 지능 보너스 연결(오라클 식 손계산, fixture는 전부 intBonus 0)', () => {
  // MAGE L7: L4 = trunc(10/4) = 2. spell_fail chance = (L4 + intBonus)*5 + 75 (magic8.c MAGE 분기).

  it('혼동 intBonus 2: chance 95라 90을 넘기고, dur = bonus + dice(2,6) = 2+3+4 = 9 (magic3.c:767)', () => {
    // intBonus를 spell_fail에 넘기지 않으면 chance 85 → 90 > 85 실패. 자기 대상 식(bonus*2 + dice +
    // MAGE L4/2 = 4+7+1 = 12)을 쓰면 dur 12가 된다.
    const caster = makeCaster({ class: MAGE, level: 7, intBonus: 2, mpCurrent: 30 })
    const { rng, consumed } = countingRng([90, 3, 4])
    const result = castDebuff(
      caster,
      ruleOf(SPELL_NO.SBEFUD),
      toCombatant(makeCreatureTarget()),
      castCtx(rng),
    )
    expect(result).toEqual({ kind: 'applied', outcome: { applied: true, flag: MBEFUD, dur: 9 } })
    expect(caster.mpCurrent).toBe(20)
    expect(consumed()).toBe(3)
  })

  it('혼동 intBonus -1: dur = -1+1+1 = 1 → MAX(5,·) = 5', () => {
    const caster = makeCaster({ class: MAGE, level: 7, intBonus: -1, mpCurrent: 30 })
    const { rng } = countingRng([1, 1, 1])
    const result = castDebuff(
      caster,
      ruleOf(SPELL_NO.SBEFUD),
      toCombatant(makeCreatureTarget()),
      castCtx(rng),
    )
    expect(result).toEqual({ kind: 'applied', outcome: { applied: true, flag: MBEFUD, dur: 5 } })
  })

  it('공포 intBonus 1: chance 90이라 88을 넘기고, dur = 600 + 5*10 + 1*150 = 800 (magic8.c:329)', () => {
    // intBonus를 spell_fail에 넘기지 않으면 chance 85 → 88 > 85 실패. *150을 빠뜨리면 651.
    const caster = makeCaster({ class: MAGE, level: 7, intBonus: 1, mpCurrent: 30 })
    const { rng, consumed } = countingRng([5, 88])
    const result = castDebuff(
      caster,
      ruleOf(SPELL_NO.SFEARS),
      toCombatant(makeCreatureTarget()),
      castCtx(rng),
    )
    expect(result).toEqual({ kind: 'applied', outcome: { applied: true, flag: MFEARS, dur: 800 } })
    expect(caster.mpCurrent).toBe(15)
    expect(consumed()).toBe(2)
  })

  it('공포 intBonus 1 + MRMAGI 대상: 800/2 = 400', () => {
    const caster = makeCaster({ class: MAGE, level: 7, intBonus: 1, mpCurrent: 30 })
    const { rng } = countingRng([5, 88])
    const result = castDebuff(
      caster,
      ruleOf(SPELL_NO.SFEARS),
      toCombatant(makeCreatureTarget({ flags: flagsWith([MRMAGI]) })),
      castCtx(rng),
    )
    expect(result).toEqual({ kind: 'applied', outcome: { applied: true, flag: MFEARS, dur: 400 } })
  })

  it('이혼대법 intBonus 2: dur = 300 + 10*10 + 2*30 = 460 (magic8.c:689)', () => {
    // *30을 빠뜨리면 402, *150(공포 배수)을 쓰면 700.
    const caster = makeCaster({ class: MAGE, level: 10, intBonus: 2, mpCurrent: 30 })
    const { rng, consumed } = countingRng([10])
    const result = castDebuff(
      caster,
      ruleOf(SPELL_NO.SCHARM),
      toCombatant(makeCreatureTarget({ level: 10 })),
      castCtx(rng),
    )
    expect(result).toEqual({ kind: 'applied', outcome: { applied: true, flag: MCHARM, dur: 460 } })
    expect(caster.mpCurrent).toBe(15)
    expect(consumed()).toBe(1)
  })

  it('이혼대법 intBonus 2 + MRMAGI 대상: 460/2 = 230', () => {
    const caster = makeCaster({ class: MAGE, level: 10, intBonus: 2, mpCurrent: 30 })
    const { rng } = countingRng([10])
    const result = castDebuff(
      caster,
      ruleOf(SPELL_NO.SCHARM),
      toCombatant(makeCreatureTarget({ level: 10, flags: flagsWith([MRMAGI]) })),
      castCtx(rng),
    )
    expect(result).toEqual({ kind: 'applied', outcome: { applied: true, flag: MCHARM, dur: 230 } })
  })
})

describe('castDebuff — 결과 판정과 pure-report', () => {
  it('failed(혼동 spell_fail 실패): 대상 인스턴스가 바뀌지 않는다', () => {
    const creature = makeCreatureTarget({ experience: 500 })
    const before = structuredClone(creature)
    const caster = makeCaster({ class: MAGE, level: 7, mpCurrent: 30 })
    const result = castDebuff(
      caster,
      ruleOf(SPELL_NO.SBEFUD),
      toCombatant(creature),
      castCtx(countingRng([100]).rng),
    )
    expect(result).toEqual({ kind: 'failed' })
    expect(creature).toEqual(before)
    expect(caster.mpCurrent).toBe(20)
  })

  it('failed(공포 dur 굴림 뒤 spell_fail 실패): 대상 불변, 마나는 차감', () => {
    const creature = makeCreatureTarget()
    const before = structuredClone(creature)
    const caster = makeCaster({ class: MAGE, level: 7, mpCurrent: 30 })
    const { rng, consumed } = countingRng([5, 100])
    const result = castDebuff(caster, ruleOf(SPELL_NO.SFEARS), toCombatant(creature), castCtx(rng))
    expect(result).toEqual({ kind: 'failed' })
    expect(consumed()).toBe(2)
    expect(creature).toEqual(before)
    expect(caster.mpCurrent).toBe(15)
  })

  it('resisted(공포 MPERMT 면역): 대상 불변', () => {
    const creature = makeCreatureTarget({ flags: flagsWith([MPERMT]) })
    const before = structuredClone(creature)
    const caster = makeCaster({ class: MAGE, level: 7, mpCurrent: 30 })
    const result = castDebuff(
      caster,
      ruleOf(SPELL_NO.SFEARS),
      toCombatant(creature),
      castCtx(countingRng([5, 1]).rng),
    )
    expect(result).toEqual({ kind: 'resisted' })
    expect(creature).toEqual(before)
  })

  it('failed(공포 MPERMT 대상 + spell_fail 실패): 면역 판정보다 spell_fail이 먼저다', () => {
    // 오라클 magic8.c:329-339 — dur 굴림 → spell_fail 실패면 return 0. MPERMT 면역은 그 뒤(:390-393)라 닿지 않는다.
    const creature = makeCreatureTarget({ flags: flagsWith([MPERMT]) })
    const before = structuredClone(creature)
    const caster = makeCaster({ class: MAGE, level: 7, mpCurrent: 30 })
    const { rng, consumed } = countingRng([5, 100])
    const result = castDebuff(caster, ruleOf(SPELL_NO.SFEARS), toCombatant(creature), castCtx(rng))
    expect(result).toEqual({ kind: 'failed' })
    expect(consumed()).toBe(2)
    expect(creature).toEqual(before)
    expect(caster.mpCurrent).toBe(15)
  })

  it('resisted(이혼대법 반탄): 대상 불변, 마나 15 차감', () => {
    const creature = makeCreatureTarget({ level: 11 })
    const before = structuredClone(creature)
    const caster = makeCaster({ class: MAGE, level: 10, mpCurrent: 30 })
    const result = castDebuff(
      caster,
      ruleOf(SPELL_NO.SCHARM),
      toCombatant(creature),
      castCtx(countingRng([10]).rng),
    )
    expect(result).toEqual({ kind: 'resisted' })
    expect(creature).toEqual(before)
    expect(caster.mpCurrent).toBe(15)
  })

  it('applied여도 castDebuff는 대상 인스턴스를 바꾸지 않는다(반영은 applyDebuffToCreature)', () => {
    const creature = makeCreatureTarget({ experience: 1000 })
    const before = structuredClone(creature)
    const caster = makeCaster({ class: DM, level: 20, mpCurrent: 30 })
    const result = castDebuff(
      caster,
      ruleOf(SPELL_NO.SDREXP),
      toCombatant(creature),
      castCtx(countingRng([1, 1, 1, 1, 1]).rng),
    )
    expect(result).toEqual({ kind: 'applied', outcome: { applied: true, expLoss: 180 } })
    expect(creature).toEqual(before)
    expect(caster.mpCurrent).toBe(30)
  })

  it('혼동·실명은 몬스터 대상에서 저항 비트가 모두 있어도 resisted를 내지 않는다', () => {
    const resistBits = flagsWith([MRMAGI, MRBEFD, MPERMT, MNOCHA, MUNKIL])
    const befuddle = castDebuff(
      makeCaster({ class: SUB_DM, level: 20, mpCurrent: 30 }),
      ruleOf(SPELL_NO.SBEFUD),
      toCombatant(makeCreatureTarget({ level: 99, flags: resistBits })),
      castCtx(countingRng([3, 4]).rng),
    )
    expect(befuddle).toEqual({ kind: 'applied', outcome: { applied: true, flag: MBEFUD, dur: 3 } })

    const blind = castDebuff(
      makeCaster({ class: SUB_DM, level: 20, mpCurrent: 30 }),
      ruleOf(SPELL_NO.SBLIND),
      toCombatant(makeCreatureTarget({ level: 99, flags: resistBits })),
      castCtx(countingRng([]).rng),
    )
    expect(blind).toEqual({ kind: 'applied', outcome: { applied: true, flag: MBLIND } })
  })

  it('효과 핸들러가 등록되지 않은 주문번호 행이면 마나를 건드리지 않고 던진다', () => {
    const rogue: DebuffCastRule = { ...ruleOf(SPELL_NO.SBEFUD), spellNo: SPELL_NO.SBLESS }
    const caster = makeCaster({ class: MAGE, level: 7, mpCurrent: 30 })
    expect(() =>
      castDebuff(
        caster,
        rogue,
        toCombatant(makeCreatureTarget()),
        castCtx(countingRng([1, 3, 4]).rng),
      ),
    ).toThrow(/핸들러/)
    expect(caster.mpCurrent).toBe(30)
  })
})

describe('applyDebuffToCreature — 라이브 몬스터 반영(스펙 §3.6)', () => {
  const NOW = 10_000

  function applied(outcome: Omit<DebuffOutcome, 'applied'>): DebuffOutcome {
    return { applied: true, ...outcome }
  }

  it('befuddle: MBEFUD를 세우고 befuddledUntil = now + dur', () => {
    const creature = makeCreatureTarget()
    applyDebuffToCreature(creature, applied({ flag: MBEFUD, dur: 7 }), NOW)
    expect(F_ISSET(creature.flags, MBEFUD)).toBe(true)
    expect(creature.befuddledUntil).toBe(NOW + 7)
    expect(creature.charmedUntil).toBeUndefined()
  })

  it('charm: MCHARM을 세우고 charmedUntil = now + dur', () => {
    const creature = makeCreatureTarget()
    applyDebuffToCreature(creature, applied({ flag: MCHARM, dur: 400 }), NOW)
    expect(F_ISSET(creature.flags, MCHARM)).toBe(true)
    expect(creature.charmedUntil).toBe(NOW + 400)
    expect(creature.befuddledUntil).toBeUndefined()
  })

  it.each([
    ['fear', MFEARS, 650],
    ['silence', MSILNC, 3600],
    ['blind', MBLIND, undefined],
  ] as const)('%s: flag만 세우고 타이머 필드는 그대로 둔다', (_name, flag, dur) => {
    const creature = makeCreatureTarget({ befuddledUntil: 5, charmedUntil: 6, experience: 1000 })
    applyDebuffToCreature(creature, applied({ flag, ...(dur !== undefined ? { dur } : {}) }), NOW)
    expect(F_ISSET(creature.flags, flag)).toBe(true)
    expect(creature.befuddledUntil).toBe(5)
    expect(creature.charmedUntil).toBe(6)
    expect(creature.experience).toBe(1000)
  })

  it('drainExp: experience를 expLoss만큼 깎고 flags는 그대로 둔다', () => {
    const flags = flagsWith([MMALES])
    const creature = makeCreatureTarget({ experience: 1000, flags })
    applyDebuffToCreature(creature, applied({ expLoss: 180 }), NOW)
    expect(creature.experience).toBe(820)
    expect(creature.flags).toBe(flags)
  })

  it('drainExp: experience가 없으면 0 - 0 = 0이 된다', () => {
    const creature = makeCreatureTarget()
    expect(creature.experience).toBeUndefined()
    applyDebuffToCreature(creature, applied({ expLoss: 0 }), NOW)
    expect(creature.experience).toBe(0)
  })

  it('flags는 F_SET 새 문자열로 재대입한다(이전 문자열 값 불변)', () => {
    const creature = makeCreatureTarget()
    const original = creature.flags
    applyDebuffToCreature(creature, applied({ flag: MFEARS, dur: 650 }), NOW)
    expect(original).toBe(ZERO16)
    expect(creature.flags).toBe(F_SET(ZERO16, MFEARS))
  })

  it('같은 효과를 다시 걸면 flag는 유지하고 타이머는 새 값으로 덮어쓴다', () => {
    const creature = makeCreatureTarget()
    applyDebuffToCreature(creature, applied({ flag: MBEFUD, dur: 9 }), NOW)
    applyDebuffToCreature(creature, applied({ flag: MBEFUD, dur: 5 }), NOW + 100)
    expect(F_ISSET(creature.flags, MBEFUD)).toBe(true)
    expect(creature.befuddledUntil).toBe(NOW + 105)

    applyDebuffToCreature(creature, applied({ flag: MCHARM, dur: 400 }), NOW)
    applyDebuffToCreature(creature, applied({ flag: MCHARM, dur: 200 }), NOW + 1)
    expect(creature.charmedUntil).toBe(NOW + 201)
  })

  it('다른 비트(MUNKIL·MMALES·MRMAGI)를 보존한다', () => {
    const creature = makeCreatureTarget({ flags: flagsWith([MUNKIL, MMALES, MRMAGI]) })
    applyDebuffToCreature(creature, applied({ flag: MSILNC, dur: 1800 }), NOW)
    expect(creature.flags).toBe(flagsWith([MUNKIL, MMALES, MRMAGI, MSILNC]))
  })

  it('enemies·hp·mp는 바꾸지 않는다', () => {
    const enemies = ['char-a']
    const creature = makeCreatureTarget({ enemies, hpcur: 17, mpcur: 4 })
    applyDebuffToCreature(creature, applied({ flag: MFEARS, dur: 650 }), NOW)
    applyDebuffToCreature(creature, applied({ expLoss: 0 }), NOW)
    expect(creature.enemies).toBe(enemies)
    expect(creature.enemies).toEqual(['char-a'])
    expect(creature.hpcur).toBe(17)
    expect(creature.mpcur).toBe(4)
  })
})

/**
 * delivery — 아이템 경로(scroll·potion·wand)는 마나를 차감하지 않는다(G1·D2). spell_fail·효과 굴림 순서는
 * CAST와 같다.
 */
describe('delivery', () => {
  it.each(ITEM_DELIVERIES)('비CAST 경로는 마나를 차감하지 않는다 — %s 적용', (delivery) => {
    // MAGE L7 int0: chance 85 — 1이면 성공, dur = 0 + dice(2,6) = 3+4 = 7.
    const caster = makeCaster({ class: MAGE, level: 7, mpCurrent: 30 })
    const target = toCombatant(makeCreatureTarget())
    const { rng } = countingRng([1, 3, 4])
    const result = castDebuff(caster, ruleOf(SPELL_NO.SBEFUD), target, { rng, delivery })
    expect(result.kind).toBe('applied')
    expect(caster.mpCurrent).toBe(30)
  })

  it.each(ITEM_DELIVERIES)(
    '비CAST 경로는 마나를 차감하지 않는다 — %s spell_fail 실패',
    (delivery) => {
      const caster = makeCaster({ class: MAGE, level: 7, mpCurrent: 30 })
      const target = toCombatant(makeCreatureTarget())
      const { rng } = countingRng([100])
      const result = castDebuff(caster, ruleOf(SPELL_NO.SBEFUD), target, { rng, delivery })
      expect(result).toEqual({ kind: 'failed' })
      expect(caster.mpCurrent).toBe(30)
    },
  )

  it.each(ITEM_DELIVERIES)('비CAST 경로는 마나를 차감하지 않는다 — %s 반탄', (delivery) => {
    // 공포 MPERMT 면역: dur 굴림(5) → spell_fail 성공(1) → 핸들러 applied:false라 resisted.
    const caster = makeCaster({ class: MAGE, level: 7, mpCurrent: 30 })
    const target = toCombatant(makeCreatureTarget({ flags: flagsWith([MPERMT]) }))
    const { rng } = countingRng([5, 1])
    const result = castDebuff(caster, ruleOf(SPELL_NO.SFEARS), target, { rng, delivery })
    expect(result).toEqual({ kind: 'resisted' })
    expect(caster.mpCurrent).toBe(30)
  })
})

/**
 * 아이템 경로(두루마리·막대)의 spell_fail(T6.4) — 혼동·실명·공포·봉합구의 spell_fail은 how 조건이 없다
 * (magic3.c:699, magic8.c:215·337·475). 코어는 경로와 무관하게 굴린다. MAGE L7 int0 chance 85 — 100이면 실패.
 * 공포·봉합구는 dur 굴림이 먼저다(아이템 경로 봉합구도 mrand(1,15)를 굴린다, magic8.c:470-473).
 */
describe('아이템 경로 spell_fail(T6.4)', () => {
  const rows = [
    ['혼동', SPELL_NO.SBEFUD, [100]],
    ['실명', SPELL_NO.SBLIND, [100]],
    ['공포', SPELL_NO.SFEARS, [5, 100]],
    ['봉합구', SPELL_NO.SSILNC, [5, 100]],
  ] as const
  const cases = rows.flatMap(([label, spellNo, rolls]) =>
    (['scroll', 'wand'] as const).map((delivery) => [label, delivery, spellNo, rolls] as const),
  )

  it.each(cases)(
    '아이템 경로 %s(%s)도 spell_fail을 굴려 실패하면 failed다',
    (_l, delivery, spellNo, rolls) => {
      const caster = makeCaster({ class: MAGE, level: 7, mpCurrent: 30 })
      const { rng, consumed } = countingRng(rolls)
      const result = castDebuff(caster, ruleOf(spellNo), toCombatant(makeCreatureTarget()), {
        rng,
        delivery,
      })
      expect(result).toEqual({ kind: 'failed' })
      expect(consumed()).toBe(rolls.length)
      expect(caster.mpCurrent).toBe(30)
    },
  )

  it.each(['scroll', 'wand'] as const)(
    '아이템 경로 이혼대법(%s)은 spell_fail을 굴리지 않는다 — dur 굴림 1개뿐(magic8.c:720-777)',
    (delivery) => {
      const caster = makeCaster({ class: MAGE, level: 7, mpCurrent: 30 })
      const { rng, consumed } = countingRng([15])
      const result = castDebuff(
        caster,
        ruleOf(SPELL_NO.SCHARM),
        toCombatant(makeCreatureTarget()),
        {
          rng,
          delivery,
        },
      )
      expect(result.kind).toBe('applied')
      expect(consumed()).toBe(1)
    },
  )

  it('아이템 경로 막대 백치술은 ctx.itemDice로 손실량을 굴린다(magic7.c:481-482)', () => {
    const caster = makeCaster({ class: DM, level: 20, mpCurrent: 30 })
    const { rng, consumed } = countingRng([3, 4])
    const result = castDebuff(
      caster,
      ruleOf(SPELL_NO.SDREXP),
      toCombatant(makeCreatureTarget({ experience: 1000 })),
      { rng, delivery: 'wand', itemDice: { ndice: 2, sdice: 8, pdice: 5 } },
    )
    expect(result).toEqual({ kind: 'applied', outcome: { applied: true, expLoss: 12 } })
    expect(consumed()).toBe(2)
  })
})

describe('사람 대상(pvp-spell-debuff-opening T5.4)', () => {
  it('ctx.targetExperience가 백치술 손실량 상한으로 효과 핸들러까지 간다(magic7.c:507)', () => {
    const caster = makeCaster({ class: DM, level: 20, mpCurrent: 30 })
    const { rng, consumed } = countingRng([5, 5, 5, 5, 5])
    const result = castDebuff(caster, ruleOf(SPELL_NO.SDREXP), toCombatant(makePlayerTarget()), {
      rng,
      delivery: 'cast',
      targetExperience: 250,
    })
    expect(result).toEqual({ kind: 'applied', outcome: { applied: true, expLoss: 250 } })
    expect(consumed()).toBe(5)
  })

  it('이혼대법 반탄은 resisted이고 마나는 차감된다(magic8.c:743·748)', () => {
    const caster = makeCaster({ class: MAGE, level: 5, mpCurrent: 30 })
    const result = castDebuff(
      caster,
      ruleOf(SPELL_NO.SCHARM),
      toCombatant(makePlayerTarget({ level: 6 })),
      castCtx(seqRng([10])),
    )
    expect(result).toEqual({ kind: 'resisted' })
    expect(caster.mpCurrent).toBe(15)
  })
})
