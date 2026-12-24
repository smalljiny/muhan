import { describe, it, expect, vi } from 'vitest'
import { createLateBinding, createTickSlotBinding } from './lateBinding.js'

/**
 * lateBinding — 월드 런타임의 지연 바인딩 슬롯 여섯이 함께 쓰는 계약을 고정한다.
 * 슬롯마다의 이름과 연결은 각 `*Binding.test.ts`가 본다.
 */

/** 부른 함수가 던진 값을 그대로 돌려준다. 던지지 않으면 테스트를 실패시킨다. */
function thrownBy(run: () => void): unknown {
  try {
    run()
  } catch (err) {
    return err
  }
  throw new Error('던져야 하는데 던지지 않았다')
}

describe('createLateBinding', () => {
  it('바인딩 전 dispatch는 아무 일도 하지 않고 undefined를 돌려준다', () => {
    const binding = createLateBinding<[number]>('시험')

    expect(binding.dispatch(1)).toBeUndefined()
  })

  it('바인딩 전 호출은 나중에 바인딩된 처리기로 소급 전달되지 않는다', () => {
    const binding = createLateBinding<[number]>('시험')
    const handler = vi.fn()

    binding.dispatch(1)
    binding.bind(handler)
    expect(handler).not.toHaveBeenCalled()

    binding.dispatch(2)
    expect(handler.mock.calls).toEqual([[2]])
  })

  it('인자 여러 개를 순서와 참조 그대로 처리기에 넘긴다', () => {
    const binding = createLateBinding<[{ id: string }, number, string[]]>('시험')
    const handler = vi.fn()
    const first = { id: 'a' }
    const third = ['x']

    binding.bind(handler)
    binding.dispatch(first, 0, third)

    expect(handler).toHaveBeenCalledTimes(1)
    expect(handler.mock.calls[0]).toHaveLength(3)
    expect(handler.mock.calls[0]?.[0]).toBe(first)
    expect(handler.mock.calls[0]?.[1]).toBe(0)
    expect(handler.mock.calls[0]?.[2]).toBe(third)
  })

  it('두 번째 bind는 라벨이 든 조립 오류를 던지고 첫 처리기를 유지한다', () => {
    const binding = createLateBinding<[number]>('시험 라벨')
    const first = vi.fn()
    const second = vi.fn()
    binding.bind(first)

    const err = thrownBy(() => binding.bind(second))

    expect(err).toBeInstanceOf(Error)
    expect((err as Error).message).toBe(
      '조립 오류: 시험 라벨 핸들러가 이미 바인딩됐다(bind는 1회만 허용)',
    )
    binding.dispatch(3)
    expect(first.mock.calls).toEqual([[3]])
    expect(second).not.toHaveBeenCalled()
  })

  it('dispatch는 바인딩 전후로 같은 함수이고 미리 받아 둔 참조에도 바인딩이 반영된다', () => {
    const binding = createLateBinding<[number]>('시험')
    const before = binding.dispatch
    const handler = vi.fn()

    binding.bind(handler)

    expect(binding.dispatch).toBe(before)
    before(5)
    expect(handler.mock.calls).toEqual([[5]])
  })

  it('처리기가 던진 것을 잡지 않고 그대로 내보낸다', () => {
    const binding = createLateBinding<[]>('시험')
    const failure = new Error('처리기 실패')
    binding.bind(() => {
      throw failure
    })

    expect(thrownBy(() => binding.dispatch())).toBe(failure)
  })

  it('인스턴스마다 바인딩 상태가 독립이다', () => {
    const a = createLateBinding<[number]>('가')
    const b = createLateBinding<[number]>('나')
    const handlerA = vi.fn()
    const handlerB = vi.fn()

    a.bind(handlerA)
    b.dispatch(1)
    expect(handlerA).not.toHaveBeenCalled()

    b.bind(handlerB)
    b.dispatch(2)
    expect(handlerA).not.toHaveBeenCalled()
    expect(handlerB.mock.calls).toEqual([[2]])
  })
})

describe('createTickSlotBinding', () => {
  it('슬롯은 받은 이름과 1초 주기를 가진다', () => {
    const { slot } = createTickSlotBinding('testSlot', '시험')

    expect(slot.name).toBe('testSlot')
    expect(slot.intervalSec).toBe(1)
  })

  it('바인딩 전 run은 undefined를 돌려주고 소급 전달하지 않으며, 바인딩 후 run은 tickSec을 넘긴다', () => {
    const { slot, bind } = createTickSlotBinding('testSlot', '시험')
    const handler = vi.fn()

    expect(slot.run(7)).toBeUndefined()
    bind(handler)
    expect(handler).not.toHaveBeenCalled()

    slot.run(42)
    expect(handler.mock.calls).toEqual([[42]])
  })

  it('두 번째 bind는 슬롯 이름이 아니라 라벨이 든 조립 오류를 던지고 첫 처리기를 유지한다', () => {
    const { slot, bind } = createTickSlotBinding('testSlot', '시험 라벨')
    const first = vi.fn()
    const second = vi.fn()
    bind(first)

    const err = thrownBy(() => bind(second))

    expect(err).toBeInstanceOf(Error)
    expect((err as Error).message).toBe(
      '조립 오류: 시험 라벨 핸들러가 이미 바인딩됐다(bind는 1회만 허용)',
    )
    slot.run(3)
    expect(first.mock.calls).toEqual([[3]])
    expect(second).not.toHaveBeenCalled()
  })

  it('slot은 바인딩 전후로 같은 객체이고 미리 받아 둔 참조에도 바인딩이 반영된다', () => {
    const binding = createTickSlotBinding('testSlot', '시험')
    const before = binding.slot
    const handler = vi.fn()

    binding.bind(handler)

    expect(binding.slot).toBe(before)
    before.run(5)
    expect(handler.mock.calls).toEqual([[5]])
  })

  it('처리기가 던진 것을 run이 그대로 내보낸다', () => {
    const { slot, bind } = createTickSlotBinding('testSlot', '시험')
    const failure = new Error('처리기 실패')
    bind(() => {
      throw failure
    })

    expect(thrownBy(() => slot.run(1))).toBe(failure)
  })

  it('인스턴스마다 바인딩 상태가 독립이다', () => {
    const a = createTickSlotBinding('a', '가')
    const b = createTickSlotBinding('b', '나')
    const handler = vi.fn()

    a.bind(handler)
    b.slot.run(9)

    expect(handler).not.toHaveBeenCalled()
    expect(() => b.bind(vi.fn())).not.toThrow()
  })
})
