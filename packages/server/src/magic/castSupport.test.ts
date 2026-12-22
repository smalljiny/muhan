import { describe, it, expect } from 'vitest'
import { SPELL_NO } from 'shared'
import { spyRng } from '../combat/dice.testutil.js'
import {
  ASSASSIN,
  BARBARIAN,
  CLERIC,
  FIGHTER,
  INVINCIBLE,
  MAGE,
  PALADIN,
} from '../combat/constants.js'
import type { Caster } from './caster.js'
import { ITEM_DELIVERIES, type SpellDelivery } from './castContext.js'
import { SUPPORT_SPELLS, type SupportSpell } from './supportSpells.js'
import { castSupport } from './castSupport.js'
import type { HealContext } from './instantEffects.js'
import { makeCaster as makeBaseCaster, makeRoom } from './offensiveSpell.testutil.js'

/**
 * castSupport 단위 테스트 — 마나 차감 → spell_fail → 효과 굴림 순서(스펙 §3.2, D8·D9·D12·D13).
 *
 * 모든 ctx는 `{ rng, room, delivery }`(HealContext, P6)로만 만든다. 굴림은 spyRng로 고정하고 `calls.length`로
 * 소비 수를 단언한다 — 굴림 개수가 곧 계약이다(spyRng는 소진 뒤 min을 반환하므로 개수 단언이 필수다).
 *
 * 기본 시전자: level 10(L4=3), intBonus 0, pietyBonus 0, RPMEXT 없는 방.
 * CLERIC spell_fail chance = (3+0)*5+65 = 80 → 80 이하 성공, 81 실패.
 */

/** 공용 makeCaster(offensiveSpell.testutil)에 이 파일의 기본값(level 10, CLERIC)을 얹는다. */
function makeCaster(over: Partial<Caster> = {}): Caster {
  return makeBaseCaster({ level: 10, class: CLERIC, ...over })
}

function makeCtx(
  rolls: readonly number[],
  delivery: SpellDelivery = 'cast',
): {
  ctx: HealContext
  calls: [number, number][]
} {
  const { rng, calls } = spyRng(rolls)
  const ctx: HealContext = { rng, room: makeRoom(), delivery }
  return { ctx, calls }
}

function spellOf(spellNo: number): SupportSpell {
  const spell = SUPPORT_SPELLS.get(spellNo)
  if (spell === undefined) throw new Error(`지원 주문 아님: ${spellNo}`)
  return spell
}

/** 오라클 마나값(스펙 §3.2 표) — 표(manaCost)에서 파생하지 않고 리터럴로 고정한다. */
const MANA_COSTS: readonly (readonly [string, number, number])[] = [
  ['회복', SPELL_NO.SVIGOR, 2],
  ['원기회복', SPELL_NO.SMENDW, 4],
  ['완치', SPELL_NO.SFHEAL, 20],
  ['해독', SPELL_NO.SCUREP, 6],
  ['치료', SPELL_NO.SRMDIS, 12],
  ['개안술', SPELL_NO.SRMBLD, 12],
  ['전회복', SPELL_NO.SRVIGO, 12],
  ['도력반', SPELL_NO.SRESTO, 0],
]

describe('castSupport', () => {
  describe('마나 차감 (D8)', () => {
    it.each(MANA_COSTS)('%s(spellNo %i)은 진입 즉시 마나 %i를 차감한다', (_name, spellNo, cost) => {
      const caster = makeCaster({ class: INVINCIBLE })
      const { ctx } = makeCtx([4, 4, 4, 4, 50])
      castSupport(caster, 0, spellOf(spellNo), ctx, true)
      expect(caster.mpCurrent).toBe(100 - cost)
    })
  })

  describe('spell_fail 적용 (D9)', () => {
    it.each([
      ['해독', SPELL_NO.SCUREP, 6],
      ['치료', SPELL_NO.SRMDIS, 12],
      ['개안술', SPELL_NO.SRMBLD, 12],
      ['전회복', SPELL_NO.SRVIGO, 12],
    ] as const)(
      '%s은 CLERIC 실패(81)면 마나 %i를 차감하고 굴림 1회만 쓴다 — 효과 미굴림',
      (_name, spellNo, cost) => {
        const caster = makeCaster()
        const { ctx, calls } = makeCtx([81, 6, 6])
        expect(castSupport(caster, 0, spellOf(spellNo), ctx, true)).toEqual({ kind: 'failed' })
        expect(caster.mpCurrent).toBe(100 - cost)
        expect(calls).toEqual([[1, 100]])
      },
    )

    it.each([
      ['해독', SPELL_NO.SCUREP],
      ['치료', SPELL_NO.SRMDIS],
      ['개안술', SPELL_NO.SRMBLD],
    ] as const)('%s은 CLERIC 성공 경계(80)에서 굴림 1회 뒤 해제한다', (_name, spellNo) => {
      const { ctx, calls } = makeCtx([80])
      const result = castSupport(makeCaster(), 0, spellOf(spellNo), ctx, true)
      expect(result.kind).toBe('restored')
      expect(calls).toEqual([[1, 100]])
    })

    it.each([
      ['INVINCIBLE', INVINCIBLE],
      ['class 0', 0],
    ] as const)('%s는 all 주문에서도 굴림 없이 성공한다', (_name, cls) => {
      const { ctx, calls } = makeCtx([])
      const result = castSupport(makeCaster({ class: cls }), 0, spellOf(SPELL_NO.SCUREP), ctx, true)
      expect(result).toEqual({ kind: 'restored', effect: { kind: 'cure', status: 'poison' } })
      expect(calls).toHaveLength(0)
    })

    it.each([
      // chance: BARBARIAN 15, FIGHTER 25, ASSASSIN 45
      ['BARBARIAN', BARBARIAN, 16],
      ['FIGHTER', FIGHTER, 26],
      ['ASSASSIN', ASSASSIN, 46],
    ] as const)(
      '원기회복은 %s에서 spell_fail을 굴리고 실패해도 마나 4를 차감한다',
      (_name, cls, failRoll) => {
        const caster = makeCaster({ class: cls })
        const { ctx, calls } = makeCtx([failRoll])
        expect(castSupport(caster, 0, spellOf(SPELL_NO.SMENDW), ctx, true)).toEqual({
          kind: 'failed',
        })
        expect(caster.mpCurrent).toBe(96)
        expect(calls).toEqual([[1, 100]])
      },
    )

    it('원기회복 FIGHTER 성공이면 spell_fail 1회 뒤 dice(2,6)을 굴린다', () => {
      const { ctx, calls } = makeCtx([25, 3, 4])
      const result = castSupport(
        makeCaster({ class: FIGHTER }),
        0,
        spellOf(SPELL_NO.SMENDW),
        ctx,
        true,
      )
      expect(result).toEqual({ kind: 'restored', effect: { kind: 'heal', amount: 7 } })
      expect(calls).toEqual([
        [1, 100],
        [1, 6],
        [1, 6],
      ])
    })

    it('원기회복은 CLERIC에서 spell_fail을 굴리지 않는다', () => {
      // heal = 0 + 2*3 + rng(1,2) + dice(2,6) = 6 + 1 + 7 = 14
      const { ctx, calls } = makeCtx([1, 3, 4])
      const result = castSupport(makeCaster(), 0, spellOf(SPELL_NO.SMENDW), ctx, true)
      expect(result).toEqual({ kind: 'restored', effect: { kind: 'heal', amount: 14 } })
      expect(calls).toEqual([
        [1, 2],
        [1, 6],
        [1, 6],
      ])
    })

    it.each([
      // MAGE는 CLERIC·PALADIN 항이 없어 회복은 rng(1,6)만 굴린다
      ['회복', SPELL_NO.SVIGOR, [[1, 6]]],
      ['완치', SPELL_NO.SFHEAL, []],
      [
        '도력반',
        SPELL_NO.SRESTO,
        [
          [1, 10],
          [1, 10],
          [1, 100],
        ],
      ],
    ] as const)('%s은 MAGE에서도 spell_fail을 굴리지 않는다', (_name, spellNo, expected) => {
      // MAGE chance = 3*5+75 = 90 — 굴렸다면 첫 호출이 [1,100]이고 효과 굴림이 하나 밀린다
      const { ctx, calls } = makeCtx([1, 1, 1])
      castSupport(makeCaster({ class: MAGE }), 0, spellOf(spellNo), ctx, true)
      expect(calls).toEqual(expected)
    })
  })

  describe('효과', () => {
    it('회복은 heal{amount}이다 (CLERIC: L4 + rng(1,2) + rng(1,6))', () => {
      // 0 + 3 + 2 + 4 = 9
      const { ctx, calls } = makeCtx([2, 4])
      const result = castSupport(makeCaster(), 0, spellOf(SPELL_NO.SVIGOR), ctx, true)
      expect(result).toEqual({ kind: 'restored', effect: { kind: 'heal', amount: 9 } })
      expect(calls).toEqual([
        [1, 2],
        [1, 6],
      ])
    })

    it('완치는 fullHeal이고 굴림이 0회다', () => {
      const { ctx, calls } = makeCtx([])
      const result = castSupport(makeCaster(), 0, spellOf(SPELL_NO.SFHEAL), ctx, true)
      expect(result).toEqual({ kind: 'restored', effect: { kind: 'fullHeal' } })
      expect(calls).toHaveLength(0)
    })

    it.each([
      ['해독', SPELL_NO.SCUREP, 'poison'],
      ['치료', SPELL_NO.SRMDIS, 'disease'],
      ['개안술', SPELL_NO.SRMBLD, 'blind'],
    ] as const)('%s은 cure{%s}이고 효과 굴림이 0회다', (_name, spellNo, status) => {
      const { ctx, calls } = makeCtx([])
      const result = castSupport(makeCaster({ class: INVINCIBLE }), 0, spellOf(spellNo), ctx, false)
      expect(result).toEqual({ kind: 'restored', effect: { kind: 'cure', status } })
      expect(calls).toHaveLength(0)
    })

    it.each([
      ['양수', 2, 4, 6],
      // D13: 3 + (-5) = -2 → max(0, -2) = 0
      ['음수(D13 0 하한)', -5, 3, 0],
    ] as const)(
      '전회복은 spell_fail 1회 뒤 rng(1,6)+pietyBonus를 heal로 낸다 — %s',
      (_label, pietyBonus, roll, amount) => {
        const { ctx, calls } = makeCtx([50, roll])
        const result = castSupport(makeCaster(), pietyBonus, spellOf(SPELL_NO.SRVIGO), ctx, true)
        expect(result).toEqual({ kind: 'restored', effect: { kind: 'heal', amount } })
        expect(calls).toEqual([
          [1, 100],
          [1, 6],
        ])
      },
    )

    it.each([
      [59, true],
      [60, false],
    ] as const)(
      '도력반은 restore{dice(2,10), rng(1,100)=%i → manaRestored %s}이다',
      (roll, manaRestored) => {
        const { ctx, calls } = makeCtx([4, 5, roll])
        const result = castSupport(
          makeCaster({ class: INVINCIBLE }),
          0,
          spellOf(SPELL_NO.SRESTO),
          ctx,
          false,
        )
        expect(result).toEqual({
          kind: 'restored',
          effect: { kind: 'restore', amount: 9, manaRestored },
        })
        expect(calls).toEqual([
          [1, 10],
          [1, 10],
          [1, 100],
        ])
      },
    )
  })

  describe('INVINCIBLE 원기회복의 selfCast 분기 (D12)', () => {
    it('selfCast:true는 INVINCIBLE 보너스 항(2*L4 + rng(1,2))을 포함한다', () => {
      // 0 + 6 + 2 + (3+4) = 15
      const { ctx, calls } = makeCtx([2, 3, 4])
      const result = castSupport(
        makeCaster({ class: INVINCIBLE }),
        0,
        spellOf(SPELL_NO.SMENDW),
        ctx,
        true,
      )
      expect(result).toEqual({ kind: 'restored', effect: { kind: 'heal', amount: 15 } })
      expect(calls).toEqual([
        [1, 2],
        [1, 6],
        [1, 6],
      ])
    })

    it('selfCast:false는 보너스 항과 그 굴림 1회가 빠진다', () => {
      // 같은 스크립트 — dice(2,6)이 앞 두 값을 쓴다: 2+3 = 5
      const { ctx, calls } = makeCtx([2, 3, 4])
      const result = castSupport(
        makeCaster({ class: INVINCIBLE }),
        0,
        spellOf(SPELL_NO.SMENDW),
        ctx,
        false,
      )
      expect(result).toEqual({ kind: 'restored', effect: { kind: 'heal', amount: 5 } })
      expect(calls).toEqual([
        [1, 6],
        [1, 6],
      ])
    })

    it('PALADIN 원기회복은 selfCast와 무관하게 PALADIN 항을 유지한다', () => {
      // PALADIN은 spell_fail 대상이 아니다. 0 + 3 + rng(1,2) + dice(2,6) = 3 + 1 + 2 = 6
      const { ctx, calls } = makeCtx([1, 1, 1])
      const result = castSupport(
        makeCaster({ class: PALADIN }),
        0,
        spellOf(SPELL_NO.SMENDW),
        ctx,
        false,
      )
      expect(result).toEqual({ kind: 'restored', effect: { kind: 'heal', amount: 6 } })
      expect(calls).toEqual([
        [1, 2],
        [1, 6],
        [1, 6],
      ])
    })
  })

  describe('표 불일치 방어', () => {
    it('회복 계열 효과인데 report 핸들러가 없으면 던진다', () => {
      const bogus: SupportSpell = { ...spellOf(SPELL_NO.SVIGOR), spellNo: SPELL_NO.SCUREP }
      const { ctx } = makeCtx([])
      expect(() => castSupport(makeCaster(), 0, bogus, ctx, true)).toThrow(/회복 핸들러/)
    })

    it('회복 계열 효과인데 핸들러가 회복이 아닌 결과를 내면 던진다', () => {
      const bogus: SupportSpell = { ...spellOf(SPELL_NO.SVIGOR), spellNo: SPELL_NO.SRECAL }
      const { ctx } = makeCtx([])
      expect(() => castSupport(makeCaster(), 0, bogus, ctx, true)).toThrow(/회복 결과/)
    })
  })
})

/**
 * delivery — 아이템 경로(scroll·potion·wand)는 마나를 차감하지 않는다(G1·D2).
 */
describe('delivery', () => {
  it.each(ITEM_DELIVERIES)('비CAST 경로는 마나를 차감하지 않는다 — %s 회복 성공', (delivery) => {
    // 비CAST 회복은 MAX(1, mrand(1,6))뿐이다(magic2.c:78-79) — 첫 굴림 2가 곧 회복량이다.
    const caster = makeCaster()
    const { ctx } = makeCtx([2, 4], delivery)
    const result = castSupport(caster, 0, spellOf(SPELL_NO.SVIGOR), ctx, true)
    expect(result).toEqual({ kind: 'restored', effect: { kind: 'heal', amount: 2 } })
    expect(caster.mpCurrent).toBe(100)
  })

  // 물약은 해독의 spell_fail을 굴리지 않으므로(magic2.c:202) 두루마리·막대만 실패 갈래를 본다.
  it.each(['scroll', 'wand'] as const)(
    '비CAST 경로는 마나를 차감하지 않는다 — %s spell_fail 실패',
    (delivery) => {
      // CLERIC chance 80 — 81이면 실패.
      const caster = makeCaster()
      const { ctx } = makeCtx([81], delivery)
      const result = castSupport(caster, 0, spellOf(SPELL_NO.SCUREP), ctx, true)
      expect(result).toEqual({ kind: 'failed' })
      expect(caster.mpCurrent).toBe(100)
    },
  )
})

/**
 * 아이템 경로 spell_fail(D10) — 원본 how 분기.
 *   - 물약 면제: vigor magic2.c:51, curepoison :202, mend :493 (`how != POTION`).
 *   - 회복 비CAST: BARBARIAN·FIGHTER만 굴린다(magic2.c:50-58) — CAST에서는 클래스 게이트(:40-43)가 먼저 막는다.
 *   - 치료·개안술·전회복은 how 조건 없이 굴린다(magic7.c:559, magic8.c:107·:45).
 * chance: BARBARIAN 15, FIGHTER 25, CLERIC 80 — 100이면 모두 실패다.
 */
describe('아이템 경로 spell_fail (D10)', () => {
  const FAIL_ROLL = 100

  it.each([
    ['회복', SPELL_NO.SVIGOR, BARBARIAN],
    ['회복', SPELL_NO.SVIGOR, FIGHTER],
    ['해독', SPELL_NO.SCUREP, CLERIC],
    ['원기회복', SPELL_NO.SMENDW, ASSASSIN],
  ] as const)(
    '물약 경로는 SVIGOR·SCUREP·SMENDW의 spell_fail을 굴리지 않는다 — %s(class %i)',
    (_name, spellNo, cls) => {
      const { ctx, calls } = makeCtx([FAIL_ROLL, FAIL_ROLL, FAIL_ROLL], 'potion')
      const result = castSupport(makeCaster({ class: cls }), 0, spellOf(spellNo), ctx, true)
      expect(result.kind).toBe('restored')
      expect(calls).not.toContainEqual([1, 100])
    },
  )

  it.each([
    ['BARBARIAN', BARBARIAN, true],
    ['FIGHTER', FIGHTER, true],
    ['CLERIC', CLERIC, false],
    ['ASSASSIN', ASSASSIN, false],
    ['MAGE', MAGE, false],
  ] as const)(
    '두루마리 경로 SVIGOR는 BARBARIAN·FIGHTER만 spell_fail을 굴린다 — %s',
    (_name, cls, rolls) => {
      const { ctx, calls } = makeCtx([FAIL_ROLL, 3], 'scroll')
      const result = castSupport(makeCaster({ class: cls }), 0, spellOf(SPELL_NO.SVIGOR), ctx, true)
      if (rolls) {
        expect(result).toEqual({ kind: 'failed' })
        expect(calls).toEqual([[1, 100]])
      } else {
        // 굴리지 않으면 첫 값이 회복 굴림 mrand(1,6)에 쓰인다.
        expect(result).toEqual({ kind: 'restored', effect: { kind: 'heal', amount: FAIL_ROLL } })
        expect(calls).toEqual([[1, 6]])
      }
    },
  )

  it.each(['scroll', 'wand'] as const)(
    '원기회복은 %s 경로에서도 BARBARIAN·FIGHTER·ASSASSIN이 굴린다(magic2.c:491-500)',
    (delivery) => {
      const { ctx, calls } = makeCtx([FAIL_ROLL], delivery)
      const result = castSupport(
        makeCaster({ class: ASSASSIN }),
        0,
        spellOf(SPELL_NO.SMENDW),
        ctx,
        true,
      )
      expect(result).toEqual({ kind: 'failed' })
      expect(calls).toEqual([[1, 100]])
    },
  )

  it.each([
    ['치료', SPELL_NO.SRMDIS],
    ['개안술', SPELL_NO.SRMBLD],
  ] as const)('%s은 물약 경로에서도 spell_fail을 굴린다(how 조건 없음)', (_name, spellNo) => {
    const { ctx, calls } = makeCtx([81], 'potion')
    expect(castSupport(makeCaster(), 0, spellOf(spellNo), ctx, true)).toEqual({ kind: 'failed' })
    expect(calls).toEqual([[1, 100]])
  })
})
