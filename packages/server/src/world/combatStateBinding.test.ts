import { describe, it, expect, vi } from 'vitest'
import { createCombatStateBinding } from './combatStateBinding.js'

/** 싸움 상태 틱 슬롯 — 나중에 조립된 전원 검사로 1Hz 월드 틱을 위임한다. 공통 계약은 `lateBinding.test.ts`가 본다. */
describe('createCombatStateBinding', () => {
  it('슬롯은 combatState 이름과 1초 주기를 가진다', () => {
    expect(createCombatStateBinding().slot).toMatchObject({ name: 'combatState', intervalSec: 1 })
  })

  it('바인딩 전 run은 버려지고 나중에 꽂은 처리기로 소급되지 않는다', () => {
    const { slot, bind } = createCombatStateBinding()
    const handler = vi.fn()

    expect(slot.run(1)).toBeUndefined()
    bind(handler)
    expect(handler).not.toHaveBeenCalled()
  })

  it('먼저 받아 둔 슬롯의 run이 바인딩 뒤 tickSec을 그대로 위임한다', () => {
    const { slot, bind } = createCombatStateBinding()
    const handler = vi.fn()

    bind(handler)
    slot.run(42)
    expect(handler).toHaveBeenCalledExactlyOnceWith(42)
  })

  it('bind를 두 번 부르면 조립 오류로 throw하고 첫 처리기를 유지한다', () => {
    const { slot, bind } = createCombatStateBinding()
    const first = vi.fn()
    const second = vi.fn()

    bind(first)
    expect(() => bind(second)).toThrow('조립 오류: 싸움 상태')
    slot.run(3)
    expect(first).toHaveBeenCalledOnce()
    expect(second).not.toHaveBeenCalled()
  })
})
