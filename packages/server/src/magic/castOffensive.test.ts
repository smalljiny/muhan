import { describe, it, expect } from 'vitest'
import { SPELL_NO, type OspellEntry } from 'shared'
import { spyRng } from '../combat/dice.testutil.js'
import { toCombatant } from '../combat/combatant.js'
import { FIGHTER, INVINCIBLE, MAGE } from '../combat/constants.js'
import { toCaster } from './caster.js'
import { castOffensiveAt, castOffensiveSelf } from './castOffensive.js'
import { castContextOf, ITEM_DELIVERIES, type CastContext } from './castContext.js'
import { computeBns, REARTH, RWINDR } from './offensiveSpell.js'
import {
  makeCaster,
  makeCreatureTarget,
  makeCtx,
  makePlayerTarget,
  makeRoom,
  ospOrThrow,
  roomWith,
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

/**
 * castOffensiveSelf — 플레이어 자기대상 공격 주문(magic1.c:894-1015, `cmnd->num == 2`).
 *
 * 오라클 순서: 주사위(max 1) → tier5 도술사 검사(거부 시 마나 미소비) → `hpcur -= dmg` → `mpcur -= osp->mp`
 * → hpcur < 1이면 1. spell_fail·마법저항·장부·영역 성장·사망이 없다.
 */
describe('castOffensiveSelf — HP·MP 감소', () => {
  it('HP는 dmg만큼, MP는 osp.mp만큼 준다(MP는 write-through)', () => {
    const state = makePlayerTarget({ class: MAGE, hpCurrent: 100, mpCurrent: 30 })
    const caster = toCaster(state)
    const { rng, calls } = spyRng([5])
    const room = makeRoom()
    const bns = computeBns(caster, SHURTS, { room, gated: true })

    const result = castOffensiveSelf(
      caster,
      SHURTS.spellNo,
      SHURTS,
      state,
      castContextOf({ rng, room }, 'cast'),
    )

    const dmg = Math.max(1, 5 + SHURTS.pdice + bns)
    expect(result).toEqual({ kind: 'self', dmg, clampedToOne: false })
    expect(state.hpCurrent).toBe(100 - dmg)
    expect(state.mpCurrent).toBe(30 - SHURTS.mp)
    expect(calls).toEqual(diceCalls(SHURTS))
  })

  it('spell_fail을 굴리지 않는다 — spell_fail이 반드시 실패할 FIGHTER도 rng 호출은 주사위뿐이다', () => {
    // FIGHTER L20 int0의 spell_fail chance는 35 — 굴렸다면 [1,100] 호출이 먼저 보인다.
    const state = makePlayerTarget({ class: FIGHTER, level: 20, hpCurrent: 100, mpCurrent: 30 })
    const { rng, calls } = spyRng([100])

    const result = castOffensiveSelf(
      toCaster(state),
      SHURTS.spellNo,
      SHURTS,
      state,
      castContextOf({ rng, room: makeRoom() }, 'cast'),
    )

    expect(result.kind).toBe('self')
    expect(calls).toEqual(diceCalls(SHURTS))
  })

  it('결과에 영역 성장 필드가 없고 시전자 realm은 그대로다', () => {
    const state = makePlayerTarget({ class: MAGE, hpCurrent: 100, mpCurrent: 30 })
    const { rng } = spyRng([8])

    const result = castOffensiveSelf(
      toCaster(state),
      SHURTS.spellNo,
      SHURTS,
      state,
      castContextOf({ rng, room: makeRoom() }, 'cast'),
    )

    expect(result).not.toHaveProperty('realmGrowth')
    expect(state.realm).toEqual([0, 0, 0, 0])
  })
})

describe('castOffensiveSelf — HP 1 클램프', () => {
  it('HP가 1 미만이 되면 1로 멈추고 clampedToOne=true이며 사망 seam은 호출되지 않는다', () => {
    const state = makePlayerTarget({ class: MAGE, hpCurrent: 2, mpCurrent: 30 })
    // 사망 seam·장부가 있는 전체 컨텍스트를 넘겨도 자기대상 경로는 쓰지 않는다.
    const { ctx, ledger, playerDeaths, creatureDeaths } = makeCtx([8], { gated: true })

    const result = castOffensiveSelf(toCaster(state), SHURTS.spellNo, SHURTS, state, ctx)

    if (result.kind !== 'self') throw new Error(`자기대상 결과를 기대했으나 ${result.kind}`)
    expect(result.dmg).toBeGreaterThanOrEqual(2)
    expect(result.clampedToOne).toBe(true)
    expect(state.hpCurrent).toBe(1)
    expect(state.mpCurrent).toBe(30 - SHURTS.mp)
    expect(playerDeaths).toHaveLength(0)
    expect(creatureDeaths).toHaveLength(0)
    expect(ledger.size).toBe(0)
  })

  it('HP가 정확히 1로 떨어지면 클램프가 아니다(clampedToOne=false)', () => {
    const state = makePlayerTarget({ class: MAGE, hpCurrent: 100, mpCurrent: 30 })
    const caster = toCaster(state)
    const room = makeRoom()
    const dmg = Math.max(1, 3 + SHURTS.pdice + computeBns(caster, SHURTS, { room, gated: true }))
    const stateAt = makePlayerTarget({ class: MAGE, hpCurrent: dmg + 1, mpCurrent: 30 })
    const { rng } = spyRng([3])

    const result = castOffensiveSelf(
      toCaster(stateAt),
      SHURTS.spellNo,
      SHURTS,
      stateAt,
      castContextOf({ rng, room }, 'cast'),
    )

    expect(result).toEqual({ kind: 'self', dmg, clampedToOne: false })
    expect(stateAt.hpCurrent).toBe(1)
  })
})

describe('castOffensiveSelf — tier5 도술사 검사', () => {
  it('비-MAGE tier5는 {kind:"mage-only"} — 주사위는 굴리고 HP·MP는 그대로다(마나 미소비)', () => {
    const state = makePlayerTarget({ class: FIGHTER, hpCurrent: 100, mpCurrent: 50 })
    const { rng, calls } = spyRng([1])

    const result = castOffensiveSelf(
      toCaster(state),
      SICEBL.spellNo,
      SICEBL,
      state,
      castContextOf({ rng, room: makeRoom() }, 'cast'),
    )

    expect(result).toEqual({ kind: 'mage-only' })
    expect(calls).toEqual(diceCalls(SICEBL))
    expect(state.hpCurrent).toBe(100)
    expect(state.mpCurrent).toBe(50)
  })

  it.each([MAGE, INVINCIBLE])('class %i tier5는 자기대상 피해가 적용된다', (cls) => {
    const state = makePlayerTarget({ class: cls, hpCurrent: 500, mpCurrent: 50 })
    const { rng } = spyRng([1])

    const result = castOffensiveSelf(
      toCaster(state),
      SICEBL.spellNo,
      SICEBL,
      state,
      castContextOf({ rng, room: makeRoom() }, 'cast'),
    )

    expect(result.kind).toBe('self')
    expect(state.hpCurrent).toBeLessThan(500)
    expect(state.mpCurrent).toBe(50 - SICEBL.mp)
  })

  it('gated=false면 비-MAGE tier5도 차단하지 않는다(D4 — CAST 한정 검사)', () => {
    const state = makePlayerTarget({ class: FIGHTER, hpCurrent: 500, mpCurrent: 50 })
    const { rng } = spyRng([1])

    const result = castOffensiveSelf(
      toCaster(state),
      SICEBL.spellNo,
      SICEBL,
      state,
      castContextOf({ rng, room: makeRoom() }, 'scroll'),
    )

    expect(result.kind).toBe('self')
    expect(state.hpCurrent).toBeLessThan(500)
  })
})

describe('castOffensiveSelf — 주사위 bns', () => {
  it('bns는 computeBns를 따른다 — 같은 realm 방(RWINDR)이면 상성 강화가 피해에 반영된다', () => {
    // MAGE int 18·WIND 숙련 — 중립 방 bns가 양수여야 강화(×2)가 관찰된다.
    const over = { class: MAGE, effectiveIntelligence: 18, realm: [0, 5000, 0, 0], mpCurrent: 30 }
    const neutralBns = computeBns(toCaster(makePlayerTarget(over)), SHURTS, {
      room: makeRoom(),
      gated: true,
    })
    const room = roomWith(RWINDR)
    const roomBns = computeBns(toCaster(makePlayerTarget(over)), SHURTS, { room, gated: true })
    expect(neutralBns).toBeGreaterThan(0)
    expect(roomBns).toBe(neutralBns * 2)

    const state = makePlayerTarget({ ...over, hpCurrent: 500 })
    const { rng } = spyRng([4])

    const result = castOffensiveSelf(
      toCaster(state),
      SHURTS.spellNo,
      SHURTS,
      state,
      castContextOf({ rng, room }, 'cast'),
    )

    const dmg = Math.max(1, 4 + SHURTS.pdice + roomBns)
    expect(result).toEqual({ kind: 'self', dmg, clampedToOne: false })
    expect(state.hpCurrent).toBe(500 - dmg)
  })

  it('피해는 최소 1이다 — 상극 방에서 bns가 음수여도 max(1)', () => {
    // WIND 주문 + REARTH 방: bns = min(-bns, -5) ≤ -5 → 1d8 최소값 1 + pdice 0 - 5 < 1.
    const state = makePlayerTarget({ class: MAGE, hpCurrent: 100, mpCurrent: 30 })
    const { rng } = spyRng([1])

    const result = castOffensiveSelf(
      toCaster(state),
      SHURTS.spellNo,
      SHURTS,
      state,
      castContextOf({ rng, room: roomWith(REARTH) }, 'cast'),
    )

    expect(result).toEqual({ kind: 'self', dmg: 1, clampedToOne: false })
    expect(state.hpCurrent).toBe(99)
  })
})

describe('castOffensiveSelf — 불변식', () => {
  it('osp.spellNo와 spellNo가 다르면 부수효과 없이 throw한다', () => {
    const state = makePlayerTarget({ class: MAGE, hpCurrent: 100, mpCurrent: 30 })
    const { rng, calls } = spyRng([1])

    expect(() =>
      castOffensiveSelf(
        toCaster(state),
        SICEBL.spellNo,
        SHURTS,
        state,
        castContextOf({ rng, room: makeRoom() }, 'cast'),
      ),
    ).toThrow()
    expect(calls).toEqual([])
    expect(state.hpCurrent).toBe(100)
    expect(state.mpCurrent).toBe(30)
  })
})

/**
 * delivery — 아이템 경로(scroll·potion·wand)는 마나를 차감하지 않는다(G1·D2, 원본 how==CAST에서만
 * `mpcur -= osp->mp`, magic1.c:922-923·1086-1087). spell_fail·피해 순서는 CAST와 같다.
 */
describe('delivery', () => {
  // makeCtx의 seqRng는 스크립트를 넘겨 호출하면 던진다 — 굴림 수가 스크립트 길이와 맞아야 통과한다.
  describe('castOffensiveAt', () => {
    it.each(ITEM_DELIVERIES)('비CAST 경로는 마나를 차감하지 않는다 — %s 명중', (delivery) => {
      // spell_fail 1회(MAGE 성공) + SHURTS 1d8 주사위 1회.
      const caster = makeCaster({ class: MAGE, mpCurrent: 30 })
      const creature = makeCreatureTarget({ hpcur: 500, hpmax: 500 })
      const { ctx } = makeCtx([1, 5], { delivery })

      const result = castOffensiveAt(
        caster,
        'me',
        toCombatant(creature),
        SHURTS.spellNo,
        SHURTS,
        ctx,
      )

      expect(result.kind).toBe('hit')
      expect(creature.hpcur).toBeLessThan(500)
      expect(caster.mpCurrent).toBe(30)
    })

    it.each(ITEM_DELIVERIES)(
      '비CAST 경로는 마나를 차감하지 않는다 — %s spell_fail 실패',
      (delivery) => {
        // FIGHTER L20 int0: chance 35. rng(1,100)=100 > 35 → 실패(주사위 없음).
        const caster = makeCaster({ class: FIGHTER, mpCurrent: 30 })
        const creature = makeCreatureTarget({ hpcur: 500, hpmax: 500 })
        const { ctx } = makeCtx([100], { delivery })

        const result = castOffensiveAt(
          caster,
          'me',
          toCombatant(creature),
          SHURTS.spellNo,
          SHURTS,
          ctx,
        )

        expect(result).toEqual({ kind: 'failed' })
        expect(caster.mpCurrent).toBe(30)
      },
    )

    it.each(ITEM_DELIVERIES)(
      '비CAST 경로는 마나를 차감하지 않는다 — %s 비-MAGE tier5도 도술사 차단 없이 명중',
      (delivery) => {
        // FIGHTER L20 int0: spell_fail chance 35 — 1이면 성공, 이어 SICEBL 주사위 ndice회.
        // gated=false라 tier5 도술사 검사를 하지 않는다.
        const caster = makeCaster({ class: FIGHTER, mpCurrent: 50 })
        const creature = makeCreatureTarget({ hpcur: 5000, hpmax: 5000 })
        const dice = Array.from({ length: SICEBL.ndice }, () => 1)
        const { ctx } = makeCtx([1, ...dice], { delivery })

        const result = castOffensiveAt(
          caster,
          'me',
          toCombatant(creature),
          SICEBL.spellNo,
          SICEBL,
          ctx,
        )

        expect(result.kind).toBe('hit')
        expect(creature.hpcur).toBeLessThan(5000)
        expect(caster.mpCurrent).toBe(50)
      },
    )
  })

  describe('castOffensiveSelf', () => {
    it.each(ITEM_DELIVERIES)('비CAST 경로는 마나를 차감하지 않는다 — %s 자기대상', (delivery) => {
      const state = makePlayerTarget({ class: MAGE, hpCurrent: 100, mpCurrent: 30 })
      const { rng } = spyRng([5])

      const result = castOffensiveSelf(
        toCaster(state),
        SHURTS.spellNo,
        SHURTS,
        state,
        castContextOf({ rng, room: makeRoom() }, delivery),
      )

      expect(result.kind).toBe('self')
      expect(state.hpCurrent).toBeLessThan(100)
      expect(state.mpCurrent).toBe(30)
    })
  })
})

/**
 * 아이템 경로 — 원본 offensive_spell의 how 분기(magic1.c:820-1200)를 분기 표 1행 = 1케이스로 단정한다.
 *   1. 마나 차감: CAST만(:922·:1086)
 *   3. bns: 아이템은 지능·숙련 없이 방 상성만(:853-891) — 상극 방 -5
 *   4. 대상 없음 → 자기 피해, HP 1 클램프(:894-1015) — 경로 무관
 *   7. 대상 경로 spell_fail: 아이템 경로도 굴린다(:1089)
 *   9. 영역 성장: how와 무관(:1125-1132)
 */
describe('아이템 경로', () => {
  /** 지능·숙련이 큰 시전자 — CAST였다면 bns가 크게 붙는다. */
  const strong = { class: MAGE, effectiveIntelligence: 18, realm: [0, 5000, 0, 0] }

  it.each(ITEM_DELIVERIES)('1. 대상·자기 모두 마나를 차감하지 않는다 — %s', (delivery) => {
    const caster = makeCaster({ class: MAGE, mpCurrent: 30 })
    const creature = makeCreatureTarget({ hpcur: 500, hpmax: 500 })
    const { ctx } = makeCtx([1, 5], { delivery })
    castOffensiveAt(caster, 'me', toCombatant(creature), SHURTS.spellNo, SHURTS, ctx)
    expect(caster.mpCurrent).toBe(30)

    const state = makePlayerTarget({ class: MAGE, hpCurrent: 100, mpCurrent: 30 })
    const { rng } = spyRng([5])
    castOffensiveSelf(
      toCaster(state),
      SHURTS.spellNo,
      SHURTS,
      state,
      castContextOf({ rng, room: makeRoom() }, delivery),
    )
    expect(state.mpCurrent).toBe(30)
  })

  it.each(ITEM_DELIVERIES)(
    '3. 중립 방에서는 지능·숙련을 더하지 않아 피해가 주사위 그대로다 — %s',
    (delivery) => {
      const state = makePlayerTarget({ ...strong, hpCurrent: 500, mpCurrent: 30 })
      const { rng } = spyRng([4])

      const result = castOffensiveSelf(
        toCaster(state),
        SHURTS.spellNo,
        SHURTS,
        state,
        castContextOf({ rng, room: makeRoom() }, delivery),
      )

      expect(result).toEqual({ kind: 'self', dmg: 4 + SHURTS.pdice, clampedToOne: false })
    },
  )

  it.each(ITEM_DELIVERIES)('3. 상극 방에서는 bns -5가 피해에 반영된다 — %s', (delivery) => {
    // SHURTS는 바람(WIND) — 땅 방(REARTH)이 상극. 1d8=8 → 8 + pdice - 5.
    const state = makePlayerTarget({ ...strong, hpCurrent: 500, mpCurrent: 30 })
    const { rng } = spyRng([8])

    const result = castOffensiveSelf(
      toCaster(state),
      SHURTS.spellNo,
      SHURTS,
      state,
      castContextOf({ rng, room: roomWith(REARTH) }, delivery),
    )

    expect(result).toEqual({ kind: 'self', dmg: 8 + SHURTS.pdice - 5, clampedToOne: false })
    expect(state.hpCurrent).toBe(500 - (8 + SHURTS.pdice - 5))
  })

  it.each(ITEM_DELIVERIES)('3. 상극 방 대상 시전도 bns -5로 피해가 줄어든다 — %s', (delivery) => {
    // MAGE spell_fail 1(성공) → 1d8=8 → 8 + pdice - 5.
    const caster = toCaster(makePlayerTarget({ ...strong, mpCurrent: 30 }))
    const creature = makeCreatureTarget({ hpcur: 500, hpmax: 500 })
    const { ctx } = makeCtx([1, 8], { delivery, room: roomWith(REARTH) })

    const result = castOffensiveAt(caster, 'me', toCombatant(creature), SHURTS.spellNo, SHURTS, ctx)

    expect(result.kind).toBe('hit')
    expect(creature.hpcur).toBe(500 - (8 + SHURTS.pdice - 5))
  })

  it.each(ITEM_DELIVERIES)('4. 자기 피해는 HP 1에서 멈추고 성공(self)이다 — %s', (delivery) => {
    const state = makePlayerTarget({ class: MAGE, hpCurrent: 2, mpCurrent: 30 })
    const { rng } = spyRng([8])

    const result = castOffensiveSelf(
      toCaster(state),
      SHURTS.spellNo,
      SHURTS,
      state,
      castContextOf({ rng, room: makeRoom() }, delivery),
    )

    expect(result).toEqual({ kind: 'self', dmg: 8 + SHURTS.pdice, clampedToOne: true })
    expect(state.hpCurrent).toBe(1)
  })

  it.each(ITEM_DELIVERIES)('7. 대상 경로는 spell_fail을 굴려 실패할 수 있다 — %s', (delivery) => {
    // FIGHTER L20 int0: chance 35. rng(1,100)=100 > 35 → 실패(주사위 없음).
    const caster = makeCaster({ class: FIGHTER, mpCurrent: 30 })
    const creature = makeCreatureTarget({ hpcur: 500, hpmax: 500 })
    const { ctx } = makeCtx([100], { delivery })

    const result = castOffensiveAt(caster, 'me', toCombatant(creature), SHURTS.spellNo, SHURTS, ctx)

    expect(result).toEqual({ kind: 'failed' })
    expect(creature.hpcur).toBe(500)
  })

  it.each(ITEM_DELIVERIES)('9. 몬스터 명중은 영역 성장량을 보고한다 — %s', (delivery) => {
    const caster = makeCaster({ class: MAGE, mpCurrent: 30 })
    const creature = makeCreatureTarget({ hpcur: 50, hpmax: 50, experience: 100 })
    const { ctx } = makeCtx([1, 5], { delivery })

    const result = castOffensiveAt(caster, 'me', toCombatant(creature), SHURTS.spellNo, SHURTS, ctx)

    if (result.kind !== 'hit') throw new Error(`hit 기대: ${result.kind}`)
    expect(result.outcome.realmGrowth).toBe(Math.trunc((result.outcome.dmg * 100) / 50))
    expect(result.outcome.realmGrowth).toBeGreaterThan(0)
  })
})
