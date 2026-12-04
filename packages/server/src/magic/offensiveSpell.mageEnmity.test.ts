import { describe, it, expect } from 'vitest'
import { SPELL_NO, ospellOf, type OspellEntry } from 'shared'
import { toCombatant } from '../combat/combatant.js'
import { fixedRng } from '../combat/dotFixtures.testutil.js'
import { F_SET, MRMAGI } from '../world/hexFlags.js'
import { MAGE, FIGHTER, CLERIC, INVINCIBLE, CARETAKER } from '../combat/constants.js'
import type { CastContext } from './castContext.js'
import { offensiveSpell, TIER5_MAGE_ONLY } from './offensiveSpell.js'
import {
  makeCaster,
  makeOsp,
  makeCreatureTarget,
  makePlayerTarget,
  makeCtx,
  ZERO16,
  expectDamage,
} from './offensiveSpell.testutil.js'

/**
 * offensiveSpell 단위 테스트 — tier5 도술사 검사(D4, 주사위 직후·gated 한정)와 creature 대상
 * 적대 등록(D5, 장부 누적 직후·HP 차감/사망 seam 전). 오라클 magic1.c:1086-1132.
 */

// ── Story 3 tier5 도술사 검사(D4) · 적대 등록(D5) ────────────────────────────
/** tier5 4종 — SICEBL 14·STHUND 38·SEQUAK 39·SFLFIL 40(magic1.c:1096-1115). */
const TIER5_SPELLS: readonly number[] = [
  SPELL_NO.SICEBL,
  SPELL_NO.STHUND,
  SPELL_NO.SEQUAK,
  SPELL_NO.SFLFIL,
]

function tier5Osp(spellNo: number): OspellEntry {
  const osp = ospellOf(spellNo)
  if (osp === undefined) throw new Error(`tier5 osp 없음: ${spellNo}`)
  return osp
}

describe('offensiveSpell — tier5 도술사 검사(주사위 직후, gated 한정)', () => {
  it('TIER5_MAGE_ONLY는 tier5 4종이다', () => {
    expect([...TIER5_MAGE_ONLY].sort((a, b) => a - b)).toEqual([14, 38, 39, 40])
  })

  it.each(TIER5_SPELLS)(
    '(a) gated 비-MAGE(class<INVINCIBLE)의 tier5(%i)는 주사위 소비 뒤 mage-only로 차단된다',
    (spellNo) => {
      const osp = tier5Osp(spellNo)
      const target = makeCreatureTarget({ hpcur: 300, hpmax: 300, experience: 100 })
      const { ctx, ledger, creatureDeaths } = makeCtx([], { gated: true })
      const calls: Array<[number, number]> = []

      const out = offensiveSpell(
        {
          caster: makeCaster({ class: FIGHTER }),
          casterId: 'char-1',
          target: toCombatant(target),
          ctx: { ...ctx, rng: fixedRng(1, calls) },
        },
        osp,
      )

      expect(out).toEqual({ blocked: 'mage-only' })
      expect(calls).toHaveLength(osp.ndice) // 주사위는 굴린다(오라클 순서)
      expect(target.hpcur).toBe(300)
      expect(ledger.size).toBe(0)
      expect(target.enemies).toEqual([])
      expect(creatureDeaths).toHaveLength(0)
    },
  )

  it('(a) 이미 사망(hp<1)한 대상이어도 MAGE 검사가 사망 가드보다 먼저다(주사위 소비 뒤 차단)', () => {
    const osp = tier5Osp(SPELL_NO.SICEBL)
    const target = makeCreatureTarget({ hpcur: 0 })
    const { ctx, ledger, creatureDeaths } = makeCtx([], { gated: true })
    const calls: Array<[number, number]> = []

    const out = offensiveSpell(
      {
        caster: makeCaster({ class: FIGHTER }),
        casterId: 'char-1',
        target: toCombatant(target),
        ctx: { ...ctx, rng: fixedRng(1, calls) },
      },
      osp,
    )

    expect(out).toEqual({ blocked: 'mage-only' })
    expect(calls).toHaveLength(osp.ndice)
    expect(target.hpcur).toBe(0)
    expect(ledger.size).toBe(0)
    expect(target.enemies).toEqual([])
    expect(creatureDeaths).toHaveLength(0)
  })

  it('(a) INVINCIBLE 미만 비-MAGE 클래스(CLERIC)도 차단된다', () => {
    const osp = tier5Osp(SPELL_NO.SICEBL)
    const target = makeCreatureTarget({ hpcur: 300 })
    const { ctx } = makeCtx([], { gated: true })
    const out = offensiveSpell(
      {
        caster: makeCaster({ class: CLERIC }),
        casterId: 'char-1',
        target: toCombatant(target),
        ctx: { ...ctx, rng: fixedRng(1) },
      },
      osp,
    )
    expect(out).toEqual({ blocked: 'mage-only' })
    expect(target.hpcur).toBe(300)
  })

  it.each([MAGE, INVINCIBLE, CARETAKER])('(b) class %i는 tier5 피해가 적용된다', (cls) => {
    const osp = tier5Osp(SPELL_NO.STHUND)
    const target = makeCreatureTarget({ hpcur: 300, hpmax: 300 })
    const { ctx } = makeCtx([], { gated: true })
    const out = expectDamage(
      offensiveSpell(
        {
          caster: makeCaster({ class: cls }),
          casterId: 'char-1',
          target: toCombatant(target),
          ctx: { ...ctx, rng: fixedRng(1) },
        },
        osp,
      ),
    )
    expect(out.dmg).toBeGreaterThan(0)
    expect(target.hpcur).toBe(300 - out.dmg)
  })

  it('(c) gated=false면 비-MAGE도 tier5 피해가 적용된다(아이템 전달 seam, D4)', () => {
    const osp = tier5Osp(SPELL_NO.SFLFIL)
    const target = makeCreatureTarget({ hpcur: 300, hpmax: 300 })
    const { ctx } = makeCtx([], { gated: false })
    const out = expectDamage(
      offensiveSpell(
        {
          caster: makeCaster({ class: FIGHTER }),
          casterId: 'char-1',
          target: toCombatant(target),
          ctx: { ...ctx, rng: fixedRng(1) },
        },
        osp,
      ),
    )
    // bns=0(gated=false) → dmg = pdice + ndice*1
    expect(out.dmg).toBe(osp.pdice + osp.ndice)
    expect(target.hpcur).toBe(300 - out.dmg)
  })

  it('비-tier5 주문은 gated 비-MAGE라도 차단되지 않는다', () => {
    const target = makeCreatureTarget({ hpcur: 30 })
    const { ctx } = makeCtx([3, 4], { gated: true })
    const out = expectDamage(
      offensiveSpell(
        {
          caster: makeCaster({ class: FIGHTER }),
          casterId: 'char-1',
          target: toCombatant(target),
          ctx,
        },
        makeOsp(),
      ),
    )
    expect(out.dmg).toBeGreaterThan(0)
  })
})

describe('offensiveSpell — creature 대상 적대 등록(D5, magic1.c:1129-1132)', () => {
  it('(d) 명중하면 enemies에 casterId가 들어가고, 사망 seam 시점에 이미 등록돼 있다', () => {
    const target = makeCreatureTarget({ hpcur: 5 })
    const { ctx } = makeCtx([3, 4], { gated: false })
    const enemiesAtDeath: string[][] = []
    const spyCtx: CastContext = {
      ...ctx,
      fireCreatureDeath: (dead) => {
        if ('enemies' in dead) enemiesAtDeath.push([...dead.enemies])
      },
    }

    const out = expectDamage(
      offensiveSpell(
        { caster: makeCaster(), casterId: 'char-1', target: toCombatant(target), ctx: spyCtx },
        makeOsp(),
      ),
    )

    expect(out.died).toBe(true)
    expect(target.enemies).toEqual(['char-1'])
    expect(enemiesAtDeath).toEqual([['char-1']])
  })

  it('(d) 사망하지 않는 명중도 등록된다', () => {
    const target = makeCreatureTarget({ hpcur: 30 })
    const { ctx } = makeCtx([3, 4], { gated: false })
    offensiveSpell(
      { caster: makeCaster(), casterId: 'char-1', target: toCombatant(target), ctx },
      makeOsp(),
    )
    expect(target.enemies).toEqual(['char-1'])
  })

  it('(e) MRMAGI로 0 피해여도 등록된다(장부 누적 직후)', () => {
    const target = makeCreatureTarget({
      hpcur: 30,
      flags: F_SET(ZERO16, MRMAGI),
      piety: 40,
      intelligence: 20,
    })
    const { ctx, ledger } = makeCtx([3, 4], { gated: false })
    const out = expectDamage(
      offensiveSpell(
        { caster: makeCaster(), casterId: 'char-1', target: toCombatant(target), ctx },
        makeOsp(),
      ),
    )
    expect(out.dmg).toBe(0)
    expect(ledger.get('char-1')).toBe(0)
    expect(target.enemies).toEqual(['char-1'])
  })

  it('(e) 사망 가드(hp<1 no-op)에서는 등록하지 않는다', () => {
    const target = makeCreatureTarget({ hpcur: 0 })
    const { ctx } = makeCtx([3, 4], { gated: false })
    offensiveSpell(
      { caster: makeCaster(), casterId: 'char-1', target: toCombatant(target), ctx },
      makeOsp(),
    )
    expect(target.enemies).toEqual([])
  })

  it('(e) MAGE 차단 경로에서는 등록하지 않는다', () => {
    const target = makeCreatureTarget({ hpcur: 300 })
    const { ctx } = makeCtx([], { gated: true })
    offensiveSpell(
      {
        caster: makeCaster({ class: FIGHTER }),
        casterId: 'char-1',
        target: toCombatant(target),
        ctx: { ...ctx, rng: fixedRng(1) },
      },
      tier5Osp(SPELL_NO.SEQUAK),
    )
    expect(target.enemies).toEqual([])
  })

  it('(f) 같은 시전자의 반복 명중은 중복 등록하지 않는다(기존 적 순서 보존)', () => {
    const target = makeCreatureTarget({ hpcur: 100, enemies: ['other'] })
    const { ctx } = makeCtx([1, 1, 1, 1], { gated: false })
    offensiveSpell(
      { caster: makeCaster(), casterId: 'char-1', target: toCombatant(target), ctx },
      makeOsp(),
    )
    offensiveSpell(
      { caster: makeCaster(), casterId: 'char-1', target: toCombatant(target), ctx },
      makeOsp(),
    )
    expect(target.enemies).toEqual(['other', 'char-1'])
  })

  it('player 대상은 creature 분기(장부 누적·적대 등록)를 타지 않고 피해만 받는다', () => {
    const target = makePlayerTarget({ hpCurrent: 30 })
    const { ctx, ledger, creatureDeaths, playerDeaths } = makeCtx([3, 4], { gated: false })
    const out = expectDamage(
      offensiveSpell(
        { caster: makeCaster(), casterId: 'mob-1', target: toCombatant(target), ctx },
        makeOsp(),
      ),
    )
    expect(out.dmg).toBe(14)
    expect(target.hpCurrent).toBe(16)
    expect(ledger.size).toBe(0)
    expect(creatureDeaths).toHaveLength(0)
    expect(playerDeaths).toHaveLength(0)
  })
})
