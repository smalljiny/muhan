import { describe, it, expect, vi } from 'vitest'
import { createRoomChangedBinding } from './roomChangedBinding.js'
import { makeRoom } from './roomFixtures.testutil.js'

/**
 * roomChangedBinding — `world/`가 `ws/`를 import하지 않고 나중에 조립된 핸들러(방 뷰 재전송)로
 * `onRoomChanged`를 위임하게 하는 지연 바인딩 슬롯.
 *
 * 고정하는 계약(creatureRemovedBinding과 같다): 바인딩 전 no-op, 바인딩 후 인자 그대로 위임, 2회 바인딩은
 * 조립 오류로 throw, `onRoomChanged` 참조는 바인딩 전후 동일(creatureTick·randomSpawn 실조립 경로는
 * `ws/creatureTickLiveWorld.roomRefresh.integration.test.ts`가 검증한다).
 */
describe('createRoomChangedBinding', () => {
  const room = makeRoom()

  it('바인딩 전 호출은 아무 것도 하지 않고 throw하지 않는다', () => {
    const binding = createRoomChangedBinding()

    expect(binding.onRoomChanged(room)).toBeUndefined()
  })

  it('바인딩 후 호출은 room을 그대로 핸들러에 위임한다', () => {
    const binding = createRoomChangedBinding()
    const handler = vi.fn()

    binding.bind(handler)
    binding.onRoomChanged(room)

    expect(handler).toHaveBeenCalledTimes(1)
    expect(handler.mock.calls[0]?.[0]).toBe(room)
  })

  it('바인딩 전 호출은 나중에 바인딩된 핸들러로 소급 전달되지 않는다', () => {
    const binding = createRoomChangedBinding()
    const handler = vi.fn()

    binding.onRoomChanged(room)
    binding.bind(handler)

    expect(handler).not.toHaveBeenCalled()
  })

  it('bind를 두 번 부르면 조립 오류로 throw하고 첫 핸들러를 유지한다', () => {
    const binding = createRoomChangedBinding()
    const first = vi.fn()
    const second = vi.fn()

    binding.bind(first)

    expect(() => binding.bind(second)).toThrow(/조립 오류/)

    binding.onRoomChanged(room)
    expect(first).toHaveBeenCalledTimes(1)
    expect(second).not.toHaveBeenCalled()
  })

  it('onRoomChanged 참조는 바인딩 전후로 동일하다', () => {
    const binding = createRoomChangedBinding()
    const before = binding.onRoomChanged
    const handler = vi.fn()

    binding.bind(handler)

    expect(binding.onRoomChanged).toBe(before)
    before(room)
    expect(handler).toHaveBeenCalledWith(room)
  })

  it('슬롯마다 독립적인 바인딩 상태를 가진다', () => {
    const a = createRoomChangedBinding()
    const b = createRoomChangedBinding()
    const handler = vi.fn()

    a.bind(handler)
    b.onRoomChanged(room)

    expect(handler).not.toHaveBeenCalled()
    expect(() => b.bind(vi.fn())).not.toThrow()
  })
})
