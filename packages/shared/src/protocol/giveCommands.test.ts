import { describe, it, expect } from 'vitest'
import { itemGiveCommandSchema, itemGiveGoldCommandSchema } from '../index.js'

/**
 * 줘 명령 스키마(item-give-command 스펙 §3.2). 물건 이름(target)·받는 사람(recipient)은 기존 지목 규칙
 * (1..COMMAND_TARGET_MAX=32자)이고, 서수(ordinal·recipientOrdinal)는 1..99·생략 가능하다. 금액은
 * item:dropGold와 같은 1..MAX_SAFE_INTEGER 정수다. 알 수 없는 키는 거부한다(strict).
 */

const NAME_32 = '가'.repeat(32)
const NAME_33 = '가'.repeat(33)

const GIVE = { type: 'item:give', target: '사과', recipient: '철수' } as const
const GIVE_GOLD = { type: 'item:giveGold', amount: 100, recipient: '철수' } as const

const acceptsGive = (value: unknown) => itemGiveCommandSchema.safeParse(value).success
const acceptsGiveGold = (value: unknown) => itemGiveGoldCommandSchema.safeParse(value).success

describe('itemGiveCommandSchema', () => {
  it('서수를 생략한 최소 형태를 받는다', () => {
    expect(itemGiveCommandSchema.parse(GIVE)).toEqual(GIVE)
  })

  it('두 서수와 id를 모두 실은 형태를 받는다', () => {
    const command = { ...GIVE, ordinal: 2, recipientOrdinal: 99, id: 'g1' }
    expect(itemGiveCommandSchema.parse(command)).toEqual(command)
  })

  it('32자 이름은 받고 33자 이름은 거부한다', () => {
    expect(acceptsGive({ ...GIVE, target: NAME_32, recipient: NAME_32 })).toBe(true)
    expect(acceptsGive({ ...GIVE, target: NAME_33 })).toBe(false)
    expect(acceptsGive({ ...GIVE, recipient: NAME_33 })).toBe(false)
  })

  it('빈 target·recipient를 거부한다', () => {
    expect(acceptsGive({ ...GIVE, target: '' })).toBe(false)
    expect(acceptsGive({ ...GIVE, recipient: '' })).toBe(false)
  })

  it('target·recipient 누락을 거부한다', () => {
    expect(acceptsGive({ type: 'item:give', recipient: '철수' })).toBe(false)
    expect(acceptsGive({ type: 'item:give', target: '사과' })).toBe(false)
  })

  it.each([0, 100, 1.5])('ordinal·recipientOrdinal %s를 거부한다', (ordinal) => {
    expect(acceptsGive({ ...GIVE, ordinal })).toBe(false)
    expect(acceptsGive({ ...GIVE, recipientOrdinal: ordinal })).toBe(false)
  })

  it('서수 경계 1·99를 받는다', () => {
    expect(acceptsGive({ ...GIVE, ordinal: 1, recipientOrdinal: 1 })).toBe(true)
    expect(acceptsGive({ ...GIVE, ordinal: 99, recipientOrdinal: 99 })).toBe(true)
  })

  it('알 수 없는 키를 거부한다', () => {
    expect(acceptsGive({ ...GIVE, amount: 1 })).toBe(false)
    expect(acceptsGive({ ...GIVE, objectId: 'o1' })).toBe(false)
  })
})

describe('itemGiveGoldCommandSchema', () => {
  it('서수를 생략한 최소 형태를 받는다', () => {
    expect(itemGiveGoldCommandSchema.parse(GIVE_GOLD)).toEqual(GIVE_GOLD)
  })

  it('받는 쪽 서수와 id를 실은 형태를 받는다', () => {
    const command = { ...GIVE_GOLD, recipientOrdinal: 3, id: 'm1' }
    expect(itemGiveGoldCommandSchema.parse(command)).toEqual(command)
  })

  it('금액 경계 1·MAX_SAFE_INTEGER를 받는다', () => {
    expect(acceptsGiveGold({ ...GIVE_GOLD, amount: 1 })).toBe(true)
    expect(acceptsGiveGold({ ...GIVE_GOLD, amount: Number.MAX_SAFE_INTEGER })).toBe(true)
  })

  it.each([0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1])('금액 %s를 거부한다', (amount) => {
    expect(acceptsGiveGold({ ...GIVE_GOLD, amount })).toBe(false)
  })

  it('금액 누락을 거부한다', () => {
    expect(acceptsGiveGold({ type: 'item:giveGold', recipient: '철수' })).toBe(false)
  })

  it('빈·33자 recipient를 거부한다', () => {
    expect(acceptsGiveGold({ ...GIVE_GOLD, recipient: '' })).toBe(false)
    expect(acceptsGiveGold({ ...GIVE_GOLD, recipient: NAME_33 })).toBe(false)
    expect(acceptsGiveGold({ ...GIVE_GOLD, recipient: NAME_32 })).toBe(true)
  })

  it.each([0, 100])('recipientOrdinal %s를 거부한다', (recipientOrdinal) => {
    expect(acceptsGiveGold({ ...GIVE_GOLD, recipientOrdinal })).toBe(false)
  })

  it('물건 지목 키(target·ordinal)와 알 수 없는 키를 거부한다', () => {
    expect(acceptsGiveGold({ ...GIVE_GOLD, target: '사과' })).toBe(false)
    expect(acceptsGiveGold({ ...GIVE_GOLD, ordinal: 1 })).toBe(false)
    expect(acceptsGiveGold({ ...GIVE_GOLD, all: true })).toBe(false)
  })
})
