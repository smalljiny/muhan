import { describe, it, expect } from 'vitest'
import {
  clientCommandSchema,
  serverEventSchema,
  itemIncinerateCommandSchema,
  itemIncineratedEventSchema,
  itemIncinerateObservedEventSchema,
} from '../index.js'

/**
 * 태워·소각 명령·이벤트의 와이어(item-burn-appraise Story 1, 스펙 §3.2). 개별 스키마 규칙(지목 필드 길이·
 * 서수 범위·strict·필수 필드)과 판별 유니온 등록을 함께 본다.
 */

const parsesCommand = (value: unknown) => itemIncinerateCommandSchema.safeParse(value).success
const parsesIncinerated = (value: unknown) => itemIncineratedEventSchema.safeParse(value).success
const parsesObserved = (value: unknown) =>
  itemIncinerateObservedEventSchema.safeParse(value).success

const ACTOR = { characterId: 'c1', name: '철수' }

describe('itemIncinerateCommandSchema — 태워 명령', () => {
  it('target만 있는 명령을 받는다', () => {
    expect(parsesCommand({ type: 'item:incinerate', target: '사과' })).toBe(true)
  })

  it('빈 target을 거부한다', () => {
    expect(parsesCommand({ type: 'item:incinerate', target: '' })).toBe(false)
  })

  it('target이 없으면 거부한다(전체 지목 없음)', () => {
    expect(parsesCommand({ type: 'item:incinerate' })).toBe(false)
  })

  it('32자 target은 받고 33자 target은 거부한다', () => {
    expect(parsesCommand({ type: 'item:incinerate', target: 'a'.repeat(32) })).toBe(true)
    expect(parsesCommand({ type: 'item:incinerate', target: 'a'.repeat(33) })).toBe(false)
  })

  it.each([1, 99])('서수 %i를 받는다', (ordinal) => {
    expect(parsesCommand({ type: 'item:incinerate', target: '사과', ordinal })).toBe(true)
  })

  it.each([0, 100, 1.5])('서수 %s를 거부한다', (ordinal) => {
    expect(parsesCommand({ type: 'item:incinerate', target: '사과', ordinal })).toBe(false)
  })

  it('상관 키 id를 선택으로 받는다', () => {
    expect(parsesCommand({ type: 'item:incinerate', target: '사과', id: 'b1' })).toBe(true)
  })

  it('알 수 없는 키를 거부한다(strict, id 지목 없음)', () => {
    expect(parsesCommand({ type: 'item:incinerate', target: '사과', objectId: 'o1' })).toBe(false)
  })
})

describe('itemIncineratedEventSchema — 본인 결과', () => {
  it('itemName·jackpot을 받는다', () => {
    expect(parsesIncinerated({ type: 'item:incinerated', itemName: '사과', jackpot: false })).toBe(
      true,
    )
  })

  it('빈 itemName을 거부한다', () => {
    expect(parsesIncinerated({ type: 'item:incinerated', itemName: '', jackpot: true })).toBe(false)
  })

  it('jackpot이 없거나 boolean이 아니면 거부한다', () => {
    expect(parsesIncinerated({ type: 'item:incinerated', itemName: '사과' })).toBe(false)
    expect(parsesIncinerated({ type: 'item:incinerated', itemName: '사과', jackpot: 1 })).toBe(
      false,
    )
  })

  it('알 수 없는 키를 거부한다', () => {
    expect(
      parsesIncinerated({ type: 'item:incinerated', itemName: '사과', jackpot: false, gold: 1 }),
    ).toBe(false)
  })
})

describe('itemIncinerateObservedEventSchema — 관찰자', () => {
  it('actor·itemName·jackpot을 받는다', () => {
    expect(
      parsesObserved({
        type: 'item:incinerateObserved',
        actor: ACTOR,
        itemName: '사과',
        jackpot: true,
      }),
    ).toBe(true)
  })

  it('빈 itemName을 거부한다', () => {
    expect(
      parsesObserved({
        type: 'item:incinerateObserved',
        actor: ACTOR,
        itemName: '',
        jackpot: true,
      }),
    ).toBe(false)
  })

  it('jackpot이 없으면 거부한다', () => {
    expect(
      parsesObserved({ type: 'item:incinerateObserved', actor: ACTOR, itemName: '사과' }),
    ).toBe(false)
  })

  it('actor는 occupantRefShape strict다 — 빈 name·알 수 없는 키를 거부한다', () => {
    const base = { type: 'item:incinerateObserved', itemName: '사과', jackpot: false }
    expect(parsesObserved({ ...base, actor: { characterId: 'c1', name: '' } })).toBe(false)
    expect(parsesObserved({ ...base, actor: { ...ACTOR, kind: 'player' } })).toBe(false)
    expect(parsesObserved({ ...base, actor: { name: '철수' } })).toBe(false)
  })
})

describe('판별 유니온 등록', () => {
  it.each([
    { type: 'item:incinerate', target: '사과' },
    { type: 'item:incinerate', target: '사과', ordinal: 2, id: 'b1' },
  ])('clientCommandSchema가 $type 명령을 받아 같은 값으로 돌려준다', (command) => {
    const result = clientCommandSchema.safeParse(command)
    expect(result.success).toBe(true)
    expect(result.data).toEqual(command)
  })

  it('clientCommandSchema가 서수 0인 item:incinerate를 거부한다', () => {
    expect(
      clientCommandSchema.safeParse({ type: 'item:incinerate', target: '사과', ordinal: 0 })
        .success,
    ).toBe(false)
  })

  it.each([
    { type: 'item:incinerated', itemName: '사과', jackpot: false },
    { type: 'item:incinerateObserved', actor: ACTOR, itemName: '사과', jackpot: true },
  ])('serverEventSchema가 $type 이벤트를 받아 같은 값으로 돌려준다', (event) => {
    const result = serverEventSchema.safeParse(event)
    expect(result.success).toBe(true)
    expect(result.data).toEqual(event)
  })

  it('serverEventSchema가 jackpot 없는 item:incinerated를 거부한다', () => {
    expect(
      serverEventSchema.safeParse({ type: 'item:incinerated', itemName: '사과' }).success,
    ).toBe(false)
  })
})
