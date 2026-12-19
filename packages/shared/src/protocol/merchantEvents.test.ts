import { describe, it, expect } from 'vitest'
import { serverEventSchema } from './events.js'
import {
  merchantListEventSchema,
  merchantObservedEventSchema,
  merchantResultEventSchema,
} from '../index.js'

/**
 * 몬스터 상점 선택·구입·관찰 이벤트 와이어 계약 테스트(monster-shop-purchase 스펙 §3.4, v34).
 * - merchant:list — 몬스터 이름과 판매 슬롯. null은 매진 칸이다.
 * - merchant:result — 본인 구입 결과.
 * - merchant:observed — 관찰자 통지. actor는 occupantRef다.
 */
function accepts(event: Record<string, unknown>): boolean {
  return serverEventSchema.safeParse(event).success
}

const actor = { characterId: 'c1', name: '홍길동' }

describe('serverEventSchema (merchant:list)', () => {
  it('판매 목록을 매진 칸(null)과 함께 받는다(빈 목록 포함)', () => {
    expect(
      accepts({
        type: 'merchant:list',
        merchant: '문주',
        items: [{ name: '단검', price: 10 }, null],
      }),
    ).toBe(true)
    expect(accepts({ type: 'merchant:list', merchant: '문주', items: [] })).toBe(true)
    expect(
      accepts({ type: 'merchant:list', merchant: '문주', items: [{ name: '단검', price: 0 }] }),
    ).toBe(true)
  })

  it('빈 이름·음수·소수 가격과 여분 필드, 필드 누락을 거부한다', () => {
    const base = { type: 'merchant:list', merchant: '문주' }
    expect(accepts({ ...base, items: [{ name: '', price: 1 }] })).toBe(false)
    expect(accepts({ ...base, items: [{ name: '단검', price: -1 }] })).toBe(false)
    expect(accepts({ ...base, items: [{ name: '단검', price: 1.5 }] })).toBe(false)
    expect(accepts({ ...base, items: [{ name: '단검', price: 1, x: 1 }] })).toBe(false)
    expect(accepts({ ...base, items: [], x: 1 })).toBe(false)
    expect(accepts({ ...base })).toBe(false)
    expect(accepts({ type: 'merchant:list', merchant: '', items: [] })).toBe(false)
    expect(accepts({ type: 'merchant:list', items: [] })).toBe(false)
  })

  it('스키마를 index에서 export한다', () => {
    expect(
      merchantListEventSchema.safeParse({ type: 'merchant:list', merchant: '문주', items: [] })
        .success,
    ).toBe(true)
  })
})

describe('serverEventSchema (merchant:result)', () => {
  it('구입 결과를 받는다(금액 0 포함)', () => {
    expect(accepts({ type: 'merchant:result', merchant: '문주', item: '단검', amount: 10 })).toBe(
      true,
    )
    expect(accepts({ type: 'merchant:result', merchant: '문주', item: '단검', amount: 0 })).toBe(
      true,
    )
  })

  it('빈 이름·음수·소수 금액·여분 필드·필드 누락을 거부한다', () => {
    const ok = { type: 'merchant:result', merchant: '문주', item: '단검', amount: 10 }
    expect(accepts({ ...ok, merchant: '' })).toBe(false)
    expect(accepts({ ...ok, item: '' })).toBe(false)
    expect(accepts({ ...ok, amount: -1 })).toBe(false)
    expect(accepts({ ...ok, amount: 1.5 })).toBe(false)
    expect(accepts({ ...ok, x: 1 })).toBe(false)
    expect(accepts({ type: 'merchant:result', merchant: '문주', item: '단검' })).toBe(false)
  })

  it('스키마를 index에서 export한다', () => {
    expect(
      merchantResultEventSchema.safeParse({
        type: 'merchant:result',
        merchant: '문주',
        item: '단검',
        amount: 10,
      }).success,
    ).toBe(true)
  })
})

describe('serverEventSchema (merchant:observed)', () => {
  const ok = { type: 'merchant:observed', actor, merchant: '문주', item: '단검', amount: 10 }

  it('관찰 통지를 받는다', () => {
    expect(accepts(ok)).toBe(true)
    expect(accepts({ ...ok, amount: 0 })).toBe(true)
  })

  it('actor 형태·빈 이름·음수·소수 금액·여분 필드·필드 누락을 거부한다', () => {
    expect(accepts({ ...ok, actor: { name: '홍길동' } })).toBe(false)
    expect(accepts({ ...ok, actor: { ...actor, x: 1 } })).toBe(false)
    expect(accepts({ ...ok, merchant: '' })).toBe(false)
    expect(accepts({ ...ok, item: '' })).toBe(false)
    expect(accepts({ ...ok, amount: -1 })).toBe(false)
    expect(accepts({ ...ok, amount: 1.5 })).toBe(false)
    expect(accepts({ ...ok, x: 1 })).toBe(false)
    const { actor: _actor, ...noActor } = ok
    expect(accepts(noActor)).toBe(false)
  })

  it('스키마를 index에서 export한다', () => {
    expect(merchantObservedEventSchema.safeParse(ok).success).toBe(true)
  })
})
