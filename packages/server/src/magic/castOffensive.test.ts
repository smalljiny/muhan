import { describe, it, expect } from 'vitest'
import { SPELL_NO, type OspellEntry } from 'shared'
import { spyRng } from '../combat/dice.testutil.js'
import { toCombatant } from '../combat/combatant.js'
import { FIGHTER, INVINCIBLE, MAGE } from '../combat/constants.js'
import { toCaster } from './caster.js'
import { castOffensiveAt } from './castOffensive.js'
import type { CastContext } from './castContext.js'
import {
  makeCaster,
  makeCreatureTarget,
  makeCtx,
  makePlayerTarget,
  ospOrThrow,
  type CtxHarness,
} from './offensiveSpell.testutil.js'

/**
 * castOffensiveAt — 공격 주문 공통 코어(magic1.c:1086-1132, offensive_spell CAST 경로).
 *
 * 오라클 순서: 마나 소비(`mpcur -= osp->mp`) → spell_fail → 피해 주사위 → tier5 도술사 검사 → 저항·장부·
 * 적대 등록·HP·사망. 마나·습득 게이트는 호출자(evaluateGate) 책임이라 이 함수는 검사하지 않는다.
 */

/** spyRng를 꽂은 gated(CAST) 컨텍스트 — 장부·사망 기록은 makeCtx 하네스를 그대로 쓴다. */
function spyCtx(
  values: readonly number[],
): CtxHarness & { calls: [number, number][]; ctx: CastContext } {
  const harness = makeCtx([], { gated: true })
  const { rng, calls } = spyRng(values)
  return { ...harness, ctx: { ...harness.ctx, rng }, calls }
}

const SHURTS = ospOrThrow(SPELL_NO.SHURTS) // tier1, mp 3, 1d8
const SICEBL = ospOrThrow(SPELL_NO.SICEBL) // tier5, MAGE 전용

/** rng 호출 목록 — 주사위 ndice회(각 [1, sdice]). */
function diceCalls(entry: OspellEntry): [number, number][] {
  return Array.from({ length: entry.ndice }, (): [number, number] => [1, entry.sdice])
}

describe('castOffensiveAt — 마나 소비(write-through)', () => {
  it('caster.mpCurrent가 osp.mp만큼 줄고 라이브 소스(PlayerCombatState)에 반영된다', () => {
    const state = makePlayerTarget({ characterId: 'me', class: MAGE, mpCurrent: 30 })
    const creature = makeCreatureTarget({ hpcur: 500, hpmax: 500 })
    const { ctx } = spyCtx([1, 5])

    castOffensiveAt(toCaster(state), 'me', toCombatant(creature), SHURTS.spellNo, SHURTS, ctx)

    expect(state.mpCurrent).toBe(30 - SHURTS.mp)
  })

  it('마나 게이트를 직접 검사하지 않는다 — 호출자 책임(evaluateGate)', () => {
    // mpCurrent < osp.mp여도 차감한다(음수). 게이트 통과를 전제로 한 코어이므로 이중 검사하지 않는다.
    const caster = makeCaster({ mpCurrent: 1 })
    const creature = makeCreatureTarget({ hpcur: 500, hpmax: 500 })
    const { ctx } = spyCtx([1, 5])

    castOffensiveAt(caster, 'me', toCombatant(creature), SHURTS.spellNo, SHURTS, ctx)

    expect(caster.mpCurrent).toBe(1 - SHURTS.mp)
  })
})

describe('castOffensiveAt — spell_fail 실패', () => {
  it('실패하면 {kind:"failed"}이고 대상 HP·장부·enemies는 그대로, 마나는 차감된 상태다', () => {
    // FIGHTER L20 int0: chance = trunc(23/4)*5+10 = 35. rng(1,100)=100 > 35 → 실패.
    const caster = makeCaster({ class: FIGHTER, mpCurrent: 30 })
    const creature = makeCreatureTarget({ hpcur: 1, hpmax: 30 })
    const { ctx, calls, ledger, creatureDeaths } = spyCtx([100])

    const result = castOffensiveAt(caster, 'me', toCombatant(creature), SHURTS.spellNo, SHURTS, ctx)

    expect(result).toEqual({ kind: 'failed' })
    expect(calls).toEqual([[1, 100]]) // 피해 주사위 없음
    expect(caster.mpCurrent).toBe(30 - SHURTS.mp)
    expect(creature.hpcur).toBe(1)
    expect(ledger.size).toBe(0)
    expect(creature.enemies).toEqual([])
    expect(creatureDeaths).toHaveLength(0)
  })
})

describe('castOffensiveAt — tier5 도술사 검사(#221)', () => {
  it('비-MAGE tier5는 {kind:"mage-only"} — 마나 차감 → spell_fail 1회 → 주사위 순으로 소비한다', () => {
    const caster = makeCaster({ class: FIGHTER, mpCurrent: 50 })
    const creature = makeCreatureTarget({ hpcur: 500, hpmax: 500 })
    const { ctx, calls, ledger } = spyCtx([1])

    const result = castOffensiveAt(caster, 'me', toCombatant(creature), SICEBL.spellNo, SICEBL, ctx)

    expect(result).toEqual({ kind: 'mage-only' })
    expect(calls).toEqual([[1, 100], ...diceCalls(SICEBL)])
    expect(caster.mpCurrent).toBe(50 - SICEBL.mp)
    expect(creature.hpcur).toBe(500)
    expect(ledger.size).toBe(0)
    expect(creature.enemies).toEqual([])
  })

  it.each([MAGE, INVINCIBLE])('class %i tier5는 피해가 적용된 {kind:"hit"}이다', (cls) => {
    const caster = makeCaster({ class: cls, mpCurrent: 50 })
    const creature = makeCreatureTarget({ hpcur: 500, hpmax: 500 })
    const { ctx } = spyCtx([1])

    const result = castOffensiveAt(caster, 'me', toCombatant(creature), SICEBL.spellNo, SICEBL, ctx)

    expect(result.kind).toBe('hit')
    expect(creature.hpcur).toBeLessThan(500)
  })
})

describe('castOffensiveAt — 명중', () => {
  it('명중이면 {kind:"hit", outcome}이고 장부·enemies에 casterId가 기록된다', () => {
    // MAGE L20 int0: chance = 5*5+75 = 100 → rng(1,100)=1 성공. 1d8 → 5, bns = mprofic(MAGE,[0..])/10.
    const caster = makeCaster({ class: MAGE, mpCurrent: 30 })
    const creature = makeCreatureTarget({ hpcur: 30, hpmax: 30 })
    const { ctx, calls, ledger } = spyCtx([1, 5])

    const result = castOffensiveAt(caster, 'me', toCombatant(creature), SHURTS.spellNo, SHURTS, ctx)

    expect(calls).toEqual([[1, 100], ...diceCalls(SHURTS)])
    if (result.kind !== 'hit') throw new Error(`명중을 기대했으나 ${result.kind}`)
    expect(result.outcome.dmg).toBeGreaterThan(0)
    expect(result.outcome.died).toBe(false)
    expect(creature.hpcur).toBe(30 - result.outcome.dmg)
    expect(ledger.get('me')).toBe(result.outcome.dmg)
    expect(creature.enemies).toEqual(['me'])
  })

  it('치명 피해면 outcome.died=true이고 사망 seam이 1회 호출된다', () => {
    const caster = makeCaster({ class: MAGE, mpCurrent: 30 })
    const creature = makeCreatureTarget({ hpcur: 1, hpmax: 30 })
    const { ctx, creatureDeaths } = spyCtx([1, 5])

    const result = castOffensiveAt(caster, 'me', toCombatant(creature), SHURTS.spellNo, SHURTS, ctx)

    expect(result).toMatchObject({ kind: 'hit', outcome: { died: true } })
    expect(creatureDeaths).toHaveLength(1)
  })
})

describe('castOffensiveAt — 불변식', () => {
  it('공격 주문 핸들러가 없는 spellNo면 부수효과 없이 throw한다', () => {
    // 비-offensive(SVIGOR)는 offensive 디스패치에 없다 — osp와 spellNo 불일치는 호출자 버그다.
    const caster = makeCaster({ mpCurrent: 30 })
    const creature = makeCreatureTarget()
    const { ctx, calls } = spyCtx([])

    expect(() =>
      castOffensiveAt(caster, 'me', toCombatant(creature), SPELL_NO.SVIGOR, SHURTS, ctx),
    ).toThrow()
    expect(caster.mpCurrent).toBe(30)
    expect(calls).toEqual([])
  })

  it('osp.spellNo와 spellNo가 다르면 부수효과 없이 throw한다', () => {
    // 둘 다 공격 주문이라 핸들러는 해석되지만 osp(SHURTS)와 spellNo(SICEBL)가 어긋난다 — 호출자 버그.
    const caster = makeCaster({ mpCurrent: 30 })
    const creature = makeCreatureTarget({ hpcur: 500, hpmax: 500 })
    const { ctx, calls } = spyCtx([1, 5])

    expect(() =>
      castOffensiveAt(caster, 'me', toCombatant(creature), SICEBL.spellNo, SHURTS, ctx),
    ).toThrow()
    expect(caster.mpCurrent).toBe(30)
    expect(calls).toEqual([])
    expect(creature.hpcur).toBe(500)
  })
})
