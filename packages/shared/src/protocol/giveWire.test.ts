import { describe, it, expect } from 'vitest'
import { clientCommandSchema, serverEventSchema } from '../index.js'

/**
 * 줘 명령·이벤트의 와이어 등록(item-give-command Story 1). 개별 스키마 규칙은
 * giveCommands.test.ts·giveEvents.test.ts가 맡고, 여기서는 판별 유니온이 줘 type을 알아보고
 * 대표 페이로드를 그대로 돌려주는지, 그 규칙(refine 포함)을 그대로 적용하는지만 본다.
 */

const parsesCommand = (value: unknown) => clientCommandSchema.safeParse(value).success
const parsesEvent = (value: unknown) => serverEventSchema.safeParse(value).success

describe('clientCommandSchema — 줘 명령', () => {
  it.each([
    { type: 'item:give', target: '사과', recipient: '철수' },
    {
      type: 'item:give',
      target: '사과',
      ordinal: 2,
      recipient: '철수',
      recipientOrdinal: 3,
      id: 'g1',
    },
    { type: 'item:giveGold', amount: 100, recipient: '철수' },
    { type: 'item:giveGold', amount: 1, recipient: '경비병', recipientOrdinal: 2, id: 'm1' },
  ])('$type 명령을 받아 입력과 같은 값으로 돌려준다', (command) => {
    const result = clientCommandSchema.safeParse(command)
    expect(result.success).toBe(true)
    expect(result.data).toEqual(command)
  })

  it('금액 0인 item:giveGold를 거부한다', () => {
    expect(parsesCommand({ type: 'item:giveGold', amount: 0, recipient: '철수' })).toBe(false)
  })

  it('받는 사람이 없는 item:give를 거부한다', () => {
    expect(parsesCommand({ type: 'item:give', target: '사과' })).toBe(false)
  })
})

describe('serverEventSchema — 줘 이벤트', () => {
  it.each([
    {
      type: 'item:given',
      recipientName: '영희',
      recipientKind: 'player',
      itemName: '사과',
      amount: null,
    },
    {
      type: 'item:given',
      recipientName: '경비병',
      recipientKind: 'creature',
      itemName: null,
      amount: 5,
    },
    { type: 'item:received', giverName: '철수', itemName: '사과', amount: null },
    { type: 'item:received', giverName: null, itemName: null, amount: 100 },
    {
      type: 'item:giveObserved',
      giverName: '철수',
      recipientName: '영희',
      recipientKind: 'player',
      itemName: '사과',
      amount: null,
    },
  ])('$type 이벤트를 받아 입력과 같은 값으로 돌려준다', (event) => {
    const result = serverEventSchema.safeParse(event)
    expect(result.success).toBe(true)
    expect(result.data).toEqual(event)
  })

  it('몬스터에게 준 물건 item:given을 거부한다(refine 적용)', () => {
    expect(
      parsesEvent({
        type: 'item:given',
        recipientName: '경비병',
        recipientKind: 'creature',
        itemName: '사과',
        amount: null,
      }),
    ).toBe(false)
  })

  it('itemName·amount가 둘 다 null인 item:received를 거부한다(refine 적용)', () => {
    expect(
      parsesEvent({ type: 'item:received', giverName: '철수', itemName: null, amount: null }),
    ).toBe(false)
  })
})
