import { describe, it, expect } from 'vitest'
import { serverEventSchema } from './events.js'
import { doorActionSchema } from '../index.js'

/**
 * 문 명령 결과·관찰 이벤트 와이어 계약 테스트(#272 스펙 §3.4 D4·D10, v31).
 * - world:doorResult — 본인 결과. useOutput은 풀어(unlock)에서만, succeeded:false는 따기 실패뿐이다.
 * - world:doorObserved — 관찰자 통지. actor는 occupantRef, phase는 따(pick)에서만 필수다.
 */
function accepts(event: Record<string, unknown>): boolean {
  return serverEventSchema.safeParse(event).success
}

const ACTIONS = ['open', 'close', 'lock', 'unlock', 'pick'] as const
const NON_PICK = ['open', 'close', 'lock', 'unlock'] as const
const actor = { characterId: 'c1', name: '홍길동' }

describe('serverEventSchema (world:doorResult)', () => {
  it('doorActionSchema는 action 5종이다', () => {
    expect(doorActionSchema.options).toEqual([...ACTIONS])
  })

  it.each(ACTIONS)('%s 결과를 받는다', (action) => {
    expect(accepts({ type: 'world:doorResult', action, exit: '북', succeeded: true })).toBe(true)
  })

  it('따기가 아닌 action의 succeeded:false는 거부한다', () => {
    for (const action of ['open', 'close', 'lock', 'unlock'] as const) {
      expect(accepts({ type: 'world:doorResult', action, exit: '북', succeeded: false })).toBe(
        false,
      )
    }
  })

  it('따기 실패는 succeeded:false로 받는다', () => {
    expect(
      accepts({ type: 'world:doorResult', action: 'pick', exit: '북', succeeded: false }),
    ).toBe(true)
  })

  it('unlock은 useOutput을 받는다(공백 한 칸 포함)', () => {
    expect(
      accepts({
        type: 'world:doorResult',
        action: 'unlock',
        exit: '문',
        succeeded: true,
        useOutput: '철컥 소리가 납니다.',
      }),
    ).toBe(true)
    expect(
      accepts({
        type: 'world:doorResult',
        action: 'unlock',
        exit: '문',
        succeeded: true,
        useOutput: ' ',
      }),
    ).toBe(true)
  })

  it.each(['open', 'close', 'lock', 'pick'] as const)('%s의 useOutput을 거부한다', (action) => {
    expect(
      accepts({ type: 'world:doorResult', action, exit: '문', succeeded: true, useOutput: 'x' }),
    ).toBe(false)
  })

  it('미지 action·미지 필드·빈 exit를 거부한다', () => {
    expect(accepts({ type: 'world:doorResult', action: 'kick', exit: '북', succeeded: true })).toBe(
      false,
    )
    expect(
      accepts({ type: 'world:doorResult', action: 'open', exit: '북', succeeded: true, x: 1 }),
    ).toBe(false)
    expect(accepts({ type: 'world:doorResult', action: 'open', exit: '', succeeded: true })).toBe(
      false,
    )
  })
})

describe('serverEventSchema (world:doorObserved)', () => {
  it.each(NON_PICK)('%s 관찰 통지를 phase 없이 받는다', (action) => {
    expect(accepts({ type: 'world:doorObserved', action, actor, exit: '북' })).toBe(true)
  })

  it.each(NON_PICK)('%s에 phase가 있으면 거부한다', (action) => {
    expect(
      accepts({ type: 'world:doorObserved', action, actor, exit: '북', phase: 'attempt' }),
    ).toBe(false)
  })

  it.each(['attempt', 'success'] as const)('pick은 phase %s를 받는다', (phase) => {
    expect(accepts({ type: 'world:doorObserved', action: 'pick', actor, exit: '북', phase })).toBe(
      true,
    )
  })

  it('pick에 phase가 없으면 거부한다', () => {
    expect(accepts({ type: 'world:doorObserved', action: 'pick', actor, exit: '북' })).toBe(false)
  })

  it('pick의 미지 phase를 거부한다', () => {
    expect(
      accepts({ type: 'world:doorObserved', action: 'pick', actor, exit: '북', phase: 'failed' }),
    ).toBe(false)
  })

  it('actor는 occupantRef 형태다(null·누락·빈 이름·여분 필드 거부)', () => {
    expect(accepts({ type: 'world:doorObserved', action: 'open', actor: null, exit: '북' })).toBe(
      false,
    )
    expect(accepts({ type: 'world:doorObserved', action: 'open', exit: '북' })).toBe(false)
    expect(
      accepts({
        type: 'world:doorObserved',
        action: 'open',
        actor: { characterId: 'c1', name: '' },
        exit: '북',
      }),
    ).toBe(false)
    expect(
      accepts({
        type: 'world:doorObserved',
        action: 'open',
        actor: { ...actor, kind: 'player' },
        exit: '북',
      }),
    ).toBe(false)
  })
})
