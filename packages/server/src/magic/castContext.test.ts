import { describe, it, expect, expectTypeOf } from 'vitest'
import type { RoomNode } from 'shared'
import type { ResolveContext } from '../combat/resolveAttack.js'
import { makeCaster } from './offensiveSpell.testutil.js'
import {
  castContextOf,
  ITEM_DELIVERIES,
  spendCastMana,
  type CastContext,
  type ItemDelivery,
  type SpellDelivery,
} from './castContext.js'

/**
 * CastContext 타입 테스트 — ResolveContext를 확장(intersection)해 전달 경로 `delivery`와 거기서 파생한
 * `gated`를 더한 시전 컨텍스트.
 *
 * gated는 how==CAST 게이트를 단일화한 플래그이고 `delivery === 'cast'`에서만 파생한다. 생성처는 모두
 * `castContextOf`를 거쳐 delivery·gated가 어긋난 조합을 만들지 않는다.
 */
const base: ResolveContext = {
  rng: (min: number, _max: number) => min,
  room: {} as RoomNode,
  now: 0,
  fireCreatureDeath: () => undefined,
  firePlayerDeath: () => undefined,
  ledger: new Map(),
}

describe('CastContext', () => {
  it('ResolveContext의 전 필드 + delivery·gated를 갖는다(구조적 확장)', () => {
    expectTypeOf<CastContext>().toMatchTypeOf<ResolveContext>()
    expectTypeOf<CastContext>().toHaveProperty('gated').toEqualTypeOf<boolean>()
    expectTypeOf<CastContext>().toHaveProperty('delivery').toEqualTypeOf<SpellDelivery>()
  })

  it('delivery·gated 불일치 조합은 컴파일 오류다(판별 유니온)', () => {
    // @ts-expect-error — 아이템 경로인데 gated=true
    const itemGated: CastContext = { ...base, delivery: 'scroll', gated: true }
    // @ts-expect-error — CAST인데 gated=false
    const castUngated: CastContext = { ...base, delivery: 'cast', gated: false }
    expect(itemGated.delivery).toBe('scroll')
    expect(castUngated.delivery).toBe('cast')
  })

  it('delivery로 좁히면 gated가 리터럴로 좁혀진다', () => {
    expectTypeOf<Extract<CastContext, { delivery: 'cast' }>['gated']>().toEqualTypeOf<true>()
    expectTypeOf<Extract<CastContext, { delivery: ItemDelivery }>['gated']>().toEqualTypeOf<false>()
  })
})

describe('castContextOf', () => {
  it("delivery 'cast'면 gated=true다", () => {
    const ctx: CastContext = castContextOf(base, 'cast')
    expect(ctx.delivery).toBe('cast')
    expect(ctx.gated).toBe(true)
  })

  it.each(ITEM_DELIVERIES)("delivery '%s'면 gated=false다", (delivery) => {
    const ctx: CastContext = castContextOf(base, delivery)
    expect(ctx.delivery).toBe(delivery)
    expect(ctx.gated).toBe(false)
  })

  it('기반 컨텍스트 필드를 그대로 싣고 원본 객체를 바꾸지 않는다', () => {
    const ctx = castContextOf(base, 'cast')
    expect(ctx.rng).toBe(base.rng)
    expect(ctx.room).toBe(base.room)
    expect(ctx.ledger).toBe(base.ledger)
    expect(ctx.now).toBe(0)
    expect(base).not.toHaveProperty('delivery')
    expect(base).not.toHaveProperty('gated')
  })

  it('부분 컨텍스트(rng·room만)에도 쓸 수 있다', () => {
    const ctx = castContextOf({ rng: base.rng, room: base.room }, 'wand')
    expect(ctx).toEqual({ rng: base.rng, room: base.room, delivery: 'wand', gated: false })
  })
})

describe('ITEM_DELIVERIES', () => {
  it('CAST를 뺀 아이템 경로 3종이다', () => {
    expect(ITEM_DELIVERIES).toEqual(['scroll', 'potion', 'wand'])
    expectTypeOf<(typeof ITEM_DELIVERIES)[number]>().toEqualTypeOf<ItemDelivery>()
  })
})

describe('spendCastMana', () => {
  it('CAST 경로면 마나를 cost만큼 차감한다', () => {
    const caster = makeCaster({ mpCurrent: 30 })
    spendCastMana(caster, 7, 'cast')
    expect(caster.mpCurrent).toBe(23)
  })

  it.each(ITEM_DELIVERIES)('%s 경로면 마나를 차감하지 않는다', (delivery) => {
    const caster = makeCaster({ mpCurrent: 30 })
    spendCastMana(caster, 7, delivery)
    expect(caster.mpCurrent).toBe(30)
  })
})
