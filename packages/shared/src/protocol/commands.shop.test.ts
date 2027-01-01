import { describe, it, expect } from 'vitest'
import { clientCommandSchema } from './commands.js'
import { COMMAND_ORDINAL_MAX, COMMAND_TARGET_MAX } from './payloads.js'
import { shopActionSchema } from '../index.js'

/**
 * 상점 명령(`item:shop`) 계약 테스트(shop-commands 스펙 §3.2 D2, v32).
 *
 * 품목·사·팔아·가치·수리가 물건 지목 형태를 공유하므로 variant 하나에 action으로 가른다. 대상이 비면
 * 서버 판정 표가 "무엇을 …" 원문으로 거부하므로 target은 선택이다. list는 target을 받되 서버가 무시한다.
 * 소지품을 가리키는 sell·value·repair는 이름 대신 objectId로도 지목한다(v100).
 */
function accepts(command: Record<string, unknown>): boolean {
  return clientCommandSchema.safeParse(command).success
}

const ACTIONS = ['list', 'buy', 'sell', 'value', 'repair'] as const

describe('clientCommandSchema (item:shop)', () => {
  it('shopActionSchema는 action 5종이다', () => {
    expect(shopActionSchema.options).toEqual([...ACTIONS])
  })

  it.each(ACTIONS)('action %s를 대상 없이·대상과 서수·id와 함께 받는다', (action) => {
    expect(accepts({ type: 'item:shop', action })).toBe(true)
    expect(accepts({ type: 'item:shop', action, target: '검', ordinal: 2, id: 'c1' })).toBe(true)
  })

  it('미지 action과 action 누락을 거부한다', () => {
    expect(accepts({ type: 'item:shop', action: 'trade', target: '검' })).toBe(false)
    expect(accepts({ type: 'item:shop', target: '검' })).toBe(false)
  })

  it('target 길이 상한을 지킨다(빈 문자열 거부)', () => {
    expect(
      accepts({ type: 'item:shop', action: 'buy', target: 'a'.repeat(COMMAND_TARGET_MAX) }),
    ).toBe(true)
    expect(
      accepts({ type: 'item:shop', action: 'buy', target: 'a'.repeat(COMMAND_TARGET_MAX + 1) }),
    ).toBe(false)
    expect(accepts({ type: 'item:shop', action: 'buy', target: '' })).toBe(false)
  })

  it('서수는 1..99만 받는다', () => {
    expect(accepts({ type: 'item:shop', action: 'sell', target: '검', ordinal: 1 })).toBe(true)
    expect(
      accepts({ type: 'item:shop', action: 'sell', target: '검', ordinal: COMMAND_ORDINAL_MAX }),
    ).toBe(true)
    expect(accepts({ type: 'item:shop', action: 'sell', target: '검', ordinal: 0 })).toBe(false)
    expect(accepts({ type: 'item:shop', action: 'sell', target: '검', ordinal: 100 })).toBe(false)
    expect(accepts({ type: 'item:shop', action: 'sell', target: '검', ordinal: 1.5 })).toBe(false)
  })

  it('target 없이 ordinal만 있으면 거부한다(hasOrdinalOnlyWithTarget)', () => {
    expect(accepts({ type: 'item:shop', action: 'buy', ordinal: 2 })).toBe(false)
    expect(accepts({ type: 'item:shop', action: 'list', ordinal: 2 })).toBe(false)
  })

  it.each(['sell', 'value', 'repair'] as const)(
    '%s는 objectId만 실은 지목을 받고 그대로 싣는다',
    (action) => {
      const command = { type: 'item:shop', action, objectId: 'obj-1', id: 'c1' }
      expect(clientCommandSchema.parse(command)).toEqual(command)
    },
  )

  // 아래 objectId 거부 셋은 회귀 시험이다. 필드가 없던 때에도 strict라 거부했다.
  it.each(['list', 'buy'] as const)('%s의 objectId를 거부한다', (action) => {
    expect(accepts({ type: 'item:shop', action, objectId: 'obj-1' })).toBe(false)
  })

  it.each([{ target: '검' }, { target: '검', ordinal: 2 }, { ordinal: 2 }])(
    'objectId와 함께 온 %j를 거부한다',
    (named) => {
      for (const action of ['sell', 'value', 'repair'] as const) {
        expect(accepts({ type: 'item:shop', action, objectId: 'obj-1', ...named })).toBe(false)
      }
    },
  )

  it('빈 objectId를 거부한다', () => {
    expect(accepts({ type: 'item:shop', action: 'sell', objectId: '' })).toBe(false)
  })

  it('여분 필드를 거부한다', () => {
    expect(accepts({ type: 'item:shop', action: 'list', extra: 1 })).toBe(false)
  })

  it('파싱 결과는 입력 필드를 그대로 싣는다', () => {
    const parsed = clientCommandSchema.parse({
      type: 'item:shop',
      action: 'repair',
      target: '갑옷',
      ordinal: 3,
    })
    expect(parsed).toEqual({ type: 'item:shop', action: 'repair', target: '갑옷', ordinal: 3 })
  })
})
