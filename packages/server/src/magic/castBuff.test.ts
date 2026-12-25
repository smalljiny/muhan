import { readFileSync } from 'node:fs'
import { describe, it, expect } from 'vitest'
import { approve, goldenFixtureSchema, SPELL_NO, type Character } from 'shared'
import type { CombatRng } from '../combat/dice.js'
import { seqRng } from '../combat/dice.testutil.js'
import { FIGHTER, MAGE } from '../combat/constants.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { RPMEXT } from '../world/roomFlags.js'
import { BUFF_CAST_RULES, type BuffCastRule } from './buffSpells.js'
import { castBuff, type BuffCastContext, type BuffCastResult } from './castBuff.js'
import { ITEM_DELIVERIES, type SpellDelivery } from './castContext.js'
import { makeCaster, makeRoom, roomWith } from './offensiveSpell.testutil.js'

/**
 * castBuff 단위 테스트(스펙 §3.6, 계획 Story 2).
 *
 * - fixture approve: `buff_cast.json`(shared 생성기의 오라클 독립 옮겨 적기) 42행을 SUT로 돌려
 *   결과 종류·남은 마나·굴림 소비 수·dur을 대조한다.
 * - 직접 케이스: 실패·거부의 대상 불변, 적용의 새 객체와 until, 재시전 덮어쓰기, RPMEXT `extended`,
 *   은둔법 외 주문의 전투 무시, 핸들러 미등록 throw, 그리고 fixture 생성기가 일부만 손계산으로 잠근
 *   주문별 마나 비용을 14종 리터럴 표로 한 번에 고정한다.
 */

const NOW = 1000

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

function ruleOf(spellNo: number): BuffCastRule {
  const rule = BUFF_CAST_RULES.get(spellNo)
  if (rule === undefined) throw new Error(`버프 주문 아님: ${spellNo}`)
  return rule
}

/** fixture 주문 이름 → 주문번호. 표의 effect 열과 독립으로 적어 표 라벨 오류도 드러나게 한다. */
const SPELL_BY_NAME: Readonly<Record<string, number>> = {
  light: SPELL_NO.SLIGHT,
  protection: SPELL_NO.SPROTE,
  bless: SPELL_NO.SBLESS,
  invisibility: SPELL_NO.SINVIS,
  detectInvisible: SPELL_NO.SDINVI,
  detectMagic: SPELL_NO.SDMAGI,
  levitate: SPELL_NO.SLEVIT,
  resistFire: SPELL_NO.SRFIRE,
  fly: SPELL_NO.SFLYSP,
  resistMagic: SPELL_NO.SRMAGI,
  knowAlignment: SPELL_NO.SKNOWA,
  resistCold: SPELL_NO.SRCOLD,
  breatheWater: SPELL_NO.SBRWAT,
  earthShield: SPELL_NO.SSSHLD,
}

interface FixtureInput {
  readonly spell: string
  readonly caster: { class: number; level: number; intBonus: number; mpCurrent: number }
  readonly rpmext: boolean
  readonly inCombat: boolean
  readonly rolls: readonly number[]
}

function makeBuffCtx(
  rng: CombatRng,
  opts: { rpmext?: boolean; inCombat?: boolean; now?: number; delivery?: SpellDelivery } = {},
): BuffCastContext {
  return {
    now: opts.now ?? NOW,
    delivery: opts.delivery ?? 'cast',
    room: opts.rpmext === true ? roomWith(RPMEXT) : makeRoom(),
    rng,
    inCombat: opts.inCombat ?? false,
  }
}

/** SUT 결과를 fixture expected 모양으로 펼친다 — applied만 dur을 싣는다. */
function toExpected(result: BuffCastResult, mpAfter: number, rngConsumed: number): unknown {
  if (result.kind !== 'applied') return { kind: result.kind, mpAfter, rngConsumed }
  return { kind: result.kind, mpAfter, rngConsumed, dur: result.dur }
}

/** 성공 굴림 — FIGHTER L8 int0의 chance 20 이하. 선악감지는 굴리지 않는다. */
function successRolls(rule: BuffCastRule): number[] {
  return rule.failRoll ? [1] : []
}

describe('체크인된 buff_cast.json 골든 fixture', () => {
  // 크로스 패키지 읽기: fixture는 shared 소유, SUT castBuff는 server 소유.
  const loadFixture = () => {
    const url = new URL('../../../shared/src/oracle/fixtures/buff_cast.json', import.meta.url)
    const parsed: unknown = JSON.parse(readFileSync(url, 'utf8'))
    const result = goldenFixtureSchema.safeParse(parsed)
    expect(result.success).toBe(true)
    if (!result.success) throw new Error('buff_cast.json 스키마 실패')
    return result.data as Parameters<typeof approve>[0]
  }

  it('manual 오라클이고 42행이다', () => {
    const fixture = loadFixture()
    expect(fixture.oracle.method).toBe('manual')
    expect(fixture.cases).toHaveLength(42)
  })

  it('approve가 castBuff SUT로 전 케이스를 throw 없이 통과한다', () => {
    // anti-tautology: expected는 buffCastFixture.ts의 독립 옮겨 적기, SUT는 castBuff 구현.
    const fixture = loadFixture()
    const sut = (input: unknown): unknown => {
      const c = input as FixtureInput
      const spellNo = SPELL_BY_NAME[c.spell]
      if (spellNo === undefined) throw new Error(`fixture 주문 이름 미지원: ${c.spell}`)
      const caster = makeCaster({ ...c.caster })
      const { rng, consumed } = countingRng(c.rolls)
      const ctx = makeBuffCtx(rng, { rpmext: c.rpmext, inCombat: c.inCombat })
      const result = castBuff(caster, ruleOf(spellNo), makeCharacter(), ctx)
      return toExpected(result, caster.mpCurrent, consumed())
    }
    expect(() => approve(fixture, sut)).not.toThrow()
  })
})

describe('castBuff — 주문별 마나 비용(원본 차감 리터럴, 시작 마나 30)', () => {
  // magic2.c:311(발광 5)·:380(수호진 10), magic3.c:65(성현진 10)·:459(은둔법 15), magic4.c:60·:181(감지 10),
  // magic5.c:514(부양술 10)·:612(방열진 12)·:713(비상술 15), magic6.c:54(보마진 12)·:149(선악감지 6),
  // magic7.c:54(방한진 12)·:156(수생술 12)·:257(지방호 12).
  const MP_AFTER: ReadonlyArray<readonly [string, number, number]> = [
    ['발광', SPELL_NO.SLIGHT, 25],
    ['수호진', SPELL_NO.SPROTE, 20],
    ['성현진', SPELL_NO.SBLESS, 20],
    ['은둔법', SPELL_NO.SINVIS, 15],
    ['은둔감지술', SPELL_NO.SDINVI, 20],
    ['주문감지술', SPELL_NO.SDMAGI, 20],
    ['부양술', SPELL_NO.SLEVIT, 20],
    ['방열진', SPELL_NO.SRFIRE, 18],
    ['비상술', SPELL_NO.SFLYSP, 15],
    ['보마진', SPELL_NO.SRMAGI, 18],
    ['선악감지', SPELL_NO.SKNOWA, 24],
    ['방한진', SPELL_NO.SRCOLD, 18],
    ['수생술', SPELL_NO.SBRWAT, 18],
    ['지방호', SPELL_NO.SSSHLD, 18],
  ]

  it('14종 모두를 덮는다', () => {
    expect(new Set(MP_AFTER.map(([, spellNo]) => spellNo))).toEqual(new Set(BUFF_CAST_RULES.keys()))
  })

  it('14종 성공 시 mpAfter를 한 표로 단언한다', () => {
    const actual = MP_AFTER.map(([name, spellNo]) => {
      const rule = ruleOf(spellNo)
      const caster = makeCaster({ class: FIGHTER, level: 8, intBonus: 0, mpCurrent: 30 })
      const { rng } = countingRng(successRolls(rule))
      const result = castBuff(caster, rule, makeCharacter(), makeBuffCtx(rng))
      return [name, spellNo, result.kind === 'applied' ? caster.mpCurrent : result.kind] as const
    })
    expect(actual).toEqual(MP_AFTER)
  })
})

describe('castBuff — 결과와 대상 불변', () => {
  it('failed: 마나만 차감하고 대상 참조·buffs를 건드리지 않는다', () => {
    const target = makeCharacter({ buffs: { [String(SPELL_NO.SPROTE)]: { until: 50 } } })
    const buffsBefore = target.buffs
    const snapshot = structuredClone(target)
    const caster = makeCaster({ class: FIGHTER, level: 8, intBonus: 0, mpCurrent: 30 })
    const { rng, consumed } = countingRng([100])

    const result = castBuff(caster, ruleOf(SPELL_NO.SPROTE), target, makeBuffCtx(rng))

    expect(result).toEqual({ kind: 'failed' })
    expect(caster.mpCurrent).toBe(20)
    expect(consumed()).toBe(1)
    expect(target.buffs).toBe(buffsBefore)
    expect(target).toEqual(snapshot)
  })

  it('rejected: 은둔법 전투 중이면 원문으로 거부하고 마나·대상을 건드리지 않는다', () => {
    const target = makeCharacter()
    const snapshot = structuredClone(target)
    const caster = makeCaster({ class: MAGE, level: 8, intBonus: 0, mpCurrent: 30 })
    const { rng, consumed } = countingRng([1])

    const result = castBuff(
      caster,
      ruleOf(SPELL_NO.SINVIS),
      target,
      makeBuffCtx(rng, { inCombat: true }),
    )

    expect(result).toEqual({ kind: 'rejected', message: '지금 싸우고 있잖아요..!!.' })
    expect(caster.mpCurrent).toBe(30)
    expect(consumed()).toBe(1)
    expect(target.buffs).toBeUndefined()
    expect(target).toEqual(snapshot)
  })

  it('applied: 새 대상의 until = now + dur이고 입력 Character는 그대로다', () => {
    const target = makeCharacter()
    const snapshot = structuredClone(target)
    const caster = makeCaster({ class: FIGHTER, level: 8, intBonus: 0, mpCurrent: 30 })
    const { rng } = countingRng([1])

    const result = castBuff(
      caster,
      ruleOf(SPELL_NO.SBLESS),
      target,
      makeBuffCtx(rng, { now: 5000 }),
    )

    if (result.kind !== 'applied') throw new Error(`applied 아님: ${result.kind}`)
    // 표준식 MAX(300, 1200 + 0*600) = 1200 (magic3.c:66-71, FIGHTER 보너스 없음).
    expect(result.dur).toBe(1200)
    expect(result.target).not.toBe(target)
    expect(result.target.buffs?.[String(SPELL_NO.SBLESS)]).toEqual({ until: 5000 + 1200 })
    expect(target).toEqual(snapshot)
  })

  it('같은 버프를 다시 걸면 until을 새 값으로 덮어쓴다', () => {
    const caster = makeCaster({ class: FIGHTER, level: 8, intBonus: 0, mpCurrent: 30 })
    const before: Character = makeCharacter({
      buffs: { [String(SPELL_NO.SDMAGI)]: { until: 99999 } },
    })
    const { rng } = countingRng([1])

    const result = castBuff(
      caster,
      ruleOf(SPELL_NO.SDMAGI),
      before,
      makeBuffCtx(rng, { now: 2000 }),
    )

    if (result.kind !== 'applied') throw new Error(`applied 아님: ${result.kind}`)
    expect(result.target.buffs?.[String(SPELL_NO.SDMAGI)]).toEqual({ until: 2000 + result.dur })
    expect(result.dur).toBe(1200)
  })

  it.each([
    [true, '방에 RPMEXT가 있으면'],
    [false, '방에 RPMEXT가 없으면'],
  ])('extended는 RPMEXT를 따른다 — %s(%s)', (rpmext) => {
    const caster = makeCaster({ class: FIGHTER, level: 8, intBonus: 0, mpCurrent: 30 })
    const { rng } = countingRng([1])

    const result = castBuff(
      caster,
      ruleOf(SPELL_NO.SFLYSP),
      makeCharacter(),
      makeBuffCtx(rng, { rpmext }),
    )

    if (result.kind !== 'applied') throw new Error(`applied 아님: ${result.kind}`)
    expect(result.extended).toBe(rpmext)
    // 비상술 RPMEXT +600 (magic5.c:719-721).
    expect(result.dur).toBe(rpmext ? 1800 : 1200)
  })

  it('발광도 RPMEXT 방이면 extended가 true다', () => {
    const caster = makeCaster({ class: FIGHTER, level: 8, intBonus: 0, mpCurrent: 30 })
    const { rng } = countingRng([1])

    const result = castBuff(
      caster,
      ruleOf(SPELL_NO.SLIGHT),
      makeCharacter(),
      makeBuffCtx(rng, { rpmext: true }),
    )

    if (result.kind !== 'applied') throw new Error(`applied 아님: ${result.kind}`)
    expect(result.extended).toBe(true)
  })

  it('은둔법 외 13종은 전투 중이어도 적용된다', () => {
    const others = [...BUFF_CAST_RULES.values()].filter((r) => r.spellNo !== SPELL_NO.SINVIS)
    expect(others).toHaveLength(13)
    for (const rule of others) {
      const caster = makeCaster({ class: FIGHTER, level: 8, intBonus: 0, mpCurrent: 30 })
      const { rng } = countingRng(successRolls(rule))
      const result = castBuff(caster, rule, makeCharacter(), makeBuffCtx(rng, { inCombat: true }))
      expect(result.kind, `주문 ${rule.spellNo}`).toBe('applied')
    }
  })

  it('효과 핸들러가 등록되지 않은 주문 행이면 마나를 건드리기 전에 던진다', () => {
    const rogue: BuffCastRule = { ...ruleOf(SPELL_NO.SPROTE), spellNo: SPELL_NO.STELEP }
    const caster = makeCaster({ class: FIGHTER, level: 8, intBonus: 0, mpCurrent: 30 })
    const { rng, consumed } = countingRng([1])

    expect(() => castBuff(caster, rogue, makeCharacter(), makeBuffCtx(rng))).toThrow(
      /효과 핸들러가 등록되지 않았다/,
    )
    expect(caster.mpCurrent).toBe(30)
    expect(consumed()).toBe(0)
  })
})

/**
 * delivery — 아이템 경로(scroll·potion·wand)는 마나를 차감하지 않는다(G1·D2). spell_fail·은둔법 전투
 * 거부 순서는 CAST와 같다.
 */
describe('delivery', () => {
  it.each(ITEM_DELIVERIES)('비CAST 경로는 마나를 차감하지 않는다 — %s 적용', (delivery) => {
    const caster = makeCaster({ class: FIGHTER, level: 8, intBonus: 0, mpCurrent: 30 })
    const { rng } = countingRng([1])
    const result = castBuff(
      caster,
      ruleOf(SPELL_NO.SPROTE),
      makeCharacter(),
      makeBuffCtx(rng, { delivery }),
    )
    expect(result.kind).toBe('applied')
    expect(caster.mpCurrent).toBe(30)
  })

  it.each(ITEM_DELIVERIES)(
    '비CAST 경로는 마나를 차감하지 않는다 — %s spell_fail 실패',
    (delivery) => {
      const caster = makeCaster({ class: FIGHTER, level: 8, intBonus: 0, mpCurrent: 30 })
      const { rng } = countingRng([100])
      const result = castBuff(
        caster,
        ruleOf(SPELL_NO.SPROTE),
        makeCharacter(),
        makeBuffCtx(rng, { delivery }),
      )
      expect(result).toEqual({ kind: 'failed' })
      expect(caster.mpCurrent).toBe(30)
    },
  )

  it.each(ITEM_DELIVERIES)(
    '비CAST 경로는 마나를 차감하지 않는다 — %s 은둔법 전투 중 거부',
    (delivery) => {
      const caster = makeCaster({ class: MAGE, level: 8, intBonus: 0, mpCurrent: 30 })
      const { rng } = countingRng([1])
      const result = castBuff(
        caster,
        ruleOf(SPELL_NO.SINVIS),
        makeCharacter(),
        makeBuffCtx(rng, { delivery, inCombat: true }),
      )
      expect(result.kind).toBe('rejected')
      expect(caster.mpCurrent).toBe(30)
    },
  )

  it('비CAST 적용은 효과 핸들러에 gated=false를 넘겨 고정 dur 1200을 쓴다', () => {
    const caster = makeCaster({ class: FIGHTER, level: 8, intBonus: 0, mpCurrent: 30 })
    const { rng } = countingRng([1])
    const result = castBuff(
      caster,
      ruleOf(SPELL_NO.SPROTE),
      makeCharacter(),
      makeBuffCtx(rng, { delivery: 'potion' }),
    )
    if (result.kind !== 'applied') throw new Error(`applied 아님: ${result.kind}`)
    expect(result.dur).toBe(1200)
  })
})

/**
 * 아이템 경로(Story 5, T5.1·T5.2) — spell_fail·은둔법 전투 중 거부는 how와 무관하고, RPMEXT 강화 표시는 CAST만이다.
 *
 * - spell_fail: 13종은 how 조건 없이 무조건 굴린다(magic2.c:302·360, magic3.c:45·433, magic4.c:44·165,
 *   magic5.c:501·599·700, magic6.c:41, magic7.c:39·142·244). 선악감지는 굴림이 없다(magic6.c:120-140).
 * - 은둔법 전투 중 거부(magic3.c:439-447)도 how 조건이 없고 spell_fail 뒤 판정이다 — 사전 게이트가 아니다(R10).
 * - RPMEXT 강화 문구는 `if(how == CAST)` 안에서만 나온다(예: magic3.c:66-70, 발광 magic2.c:308-310).
 */
describe('아이템 경로 — spell_fail·전투 거부·extended', () => {
  it.each(ITEM_DELIVERIES)('아이템 경로 은둔법은 전투 중이면 rejected — %s', (delivery) => {
    const caster = makeCaster({ class: MAGE, level: 8, intBonus: 0, mpCurrent: 30 })
    const { rng, consumed } = countingRng([1])
    const target = makeCharacter()

    const result = castBuff(
      caster,
      ruleOf(SPELL_NO.SINVIS),
      target,
      makeBuffCtx(rng, { delivery, inCombat: true }),
    )

    expect(result).toEqual({ kind: 'rejected', message: '지금 싸우고 있잖아요..!!.' })
    // spell_fail 굴림 1회 뒤의 거부다(magic3.c:433 → :439).
    expect(consumed()).toBe(1)
    expect(target.buffs ?? {}).toEqual({})
  })

  it.each(ITEM_DELIVERIES)('아이템 경로 선악감지는 spell_fail을 굴리지 않는다 — %s', (delivery) => {
    const caster = makeCaster({ class: FIGHTER, level: 8, intBonus: 0, mpCurrent: 30 })
    const { rng, consumed } = countingRng([])

    const result = castBuff(
      caster,
      ruleOf(SPELL_NO.SKNOWA),
      makeCharacter(),
      makeBuffCtx(rng, { delivery }),
    )

    expect(result.kind).toBe('applied')
    expect(consumed()).toBe(0)
  })

  it.each(ITEM_DELIVERIES)('아이템 경로 13종은 spell_fail을 1회 굴린다 — %s', (delivery) => {
    const rolled = [...BUFF_CAST_RULES.values()].filter((r) => r.spellNo !== SPELL_NO.SKNOWA)
    expect(rolled).toHaveLength(13)
    for (const rule of rolled) {
      const caster = makeCaster({ class: FIGHTER, level: 8, intBonus: 0, mpCurrent: 30 })
      const { rng, consumed } = countingRng([100])
      const result = castBuff(caster, rule, makeCharacter(), makeBuffCtx(rng, { delivery }))
      expect(result.kind, `주문 ${rule.spellNo}`).toBe('failed')
      expect(consumed(), `주문 ${rule.spellNo}`).toBe(1)
    }
  })

  it.each(ITEM_DELIVERIES)('아이템 경로 extended는 false — %s, RPMEXT 방', (delivery) => {
    for (const spellNo of [SPELL_NO.SFLYSP, SPELL_NO.SLIGHT, SPELL_NO.SPROTE]) {
      const caster = makeCaster({ class: FIGHTER, level: 8, intBonus: 0, mpCurrent: 30 })
      const { rng } = countingRng([1])
      const result = castBuff(
        caster,
        ruleOf(spellNo),
        makeCharacter(),
        makeBuffCtx(rng, { delivery, rpmext: true }),
      )
      if (result.kind !== 'applied') throw new Error(`applied 아님: ${result.kind}`)
      expect(result.extended, `주문 ${spellNo}`).toBe(false)
    }
  })

  it('CAST 경로 extended는 RPMEXT 방이면 그대로 true다', () => {
    const caster = makeCaster({ class: FIGHTER, level: 8, intBonus: 0, mpCurrent: 30 })
    const { rng } = countingRng([1])
    const result = castBuff(
      caster,
      ruleOf(SPELL_NO.SPROTE),
      makeCharacter(),
      makeBuffCtx(rng, { delivery: 'cast', rpmext: true }),
    )
    if (result.kind !== 'applied') throw new Error(`applied 아님: ${result.kind}`)
    expect(result.extended).toBe(true)
  })
})
