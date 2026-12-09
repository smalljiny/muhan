import { describe, it, expect, vi } from 'vitest'
import { createUpDmgExpiryBinding } from './upDmgExpiryBinding.js'

/**
 * upDmgExpiryBinding — `world/`가 `ws/`·`combat/`을 import하지 않고 나중에 조립된 잠력격발 만료 처리기로
 * 1Hz 월드 tick 슬롯을 위임하게 하는 지연 바인딩 슬롯(#249, 스펙 §3.5·D19).
 *
 * 고정하는 계약(`healthPulseBinding` 선례): 슬롯은 이름 `upDmgExpiry`·주기 1초, 바인딩 전 no-op, 바인딩 후
 * tickSec 그대로 위임, 2회 바인딩은 조립 오류로 throw하고 첫 핸들러 유지, `slot` 참조는 바인딩 전후 동일.
 */
describe('createUpDmgExpiryBinding', () => {
  it('슬롯은 upDmgExpiry 이름과 1초 주기를 가진다', () => {
    const { slot } = createUpDmgExpiryBinding()

    expect(slot.name).toBe('upDmgExpiry')
    expect(slot.intervalSec).toBe(1)
  })

  it('바인딩 전 run은 아무 것도 하지 않고 throw하지 않는다', () => {
    const binding = createUpDmgExpiryBinding()

    expect(binding.slot.run(7)).toBeUndefined()
  })

  it('바인딩 후 run은 tickSec을 그대로 핸들러에 위임한다', () => {
    const binding = createUpDmgExpiryBinding()
    const handler = vi.fn()

    binding.bind(handler)
    binding.slot.run(42)

    expect(handler).toHaveBeenCalledTimes(1)
    expect(handler).toHaveBeenCalledWith(42)
  })

  it('바인딩 전 run은 나중에 바인딩된 핸들러로 소급 전달되지 않는다', () => {
    const binding = createUpDmgExpiryBinding()
    const handler = vi.fn()

    binding.slot.run(1)
    binding.bind(handler)

    expect(handler).not.toHaveBeenCalled()
  })

  it('bind를 두 번 부르면 조립 오류로 throw하고 첫 핸들러를 유지한다', () => {
    const binding = createUpDmgExpiryBinding()
    const first = vi.fn()
    const second = vi.fn()

    binding.bind(first)

    expect(() => binding.bind(second)).toThrow(/조립 오류/)

    binding.slot.run(3)
    expect(first).toHaveBeenCalledTimes(1)
    expect(first).toHaveBeenCalledWith(3)
    expect(second).not.toHaveBeenCalled()
  })

  it('slot 참조는 바인딩 전후로 동일하고 먼저 받아 둔 참조에도 바인딩이 반영된다', () => {
    const binding = createUpDmgExpiryBinding()
    const before = binding.slot
    const handler = vi.fn()

    binding.bind(handler)

    expect(binding.slot).toBe(before)
    before.run(5)
    expect(handler).toHaveBeenCalledWith(5)
  })

  it('슬롯마다 독립적인 바인딩 상태를 가진다', () => {
    const a = createUpDmgExpiryBinding()
    const b = createUpDmgExpiryBinding()
    const handler = vi.fn()

    a.bind(handler)
    b.slot.run(9)

    expect(handler).not.toHaveBeenCalled()
    expect(() => b.bind(vi.fn())).not.toThrow()
  })
})
