import { describe, it, expect, vi } from 'vitest'
import { createCreatureWanderedBinding, type OnCreatureWandered } from './wanderNoticeBinding.js'
import { makeCreature, makeRoom } from './roomFixtures.testutil.js'

/**
 * wanderNoticeBinding — `world/`가 `ws/`를 import하지 않고 나중에 조립된 핸들러로 `onCreatureWandered`를
 * 위임하게 하는 지연 바인딩 슬롯.
 *
 * 고정하는 계약(roomChangedBinding과 같다): 바인딩 전 no-op, 바인딩 후 인자 그대로 위임, 2회 바인딩은
 * 조립 오류로 throw, `onCreatureWandered` 참조는 바인딩 전후 동일.
 */
describe('createCreatureWanderedBinding', () => {
  const room = makeRoom()
  const creature = makeCreature('1:c0', '건달')
  const arrived = { change: 'arrived', count: 3 } as const
  const left = { change: 'left' } as const

  it('바인딩 전 호출은 아무 것도 하지 않고 throw하지 않는다', () => {
    const binding = createCreatureWanderedBinding()

    expect(binding.onCreatureWandered(room, creature, left)).toBeUndefined()
  })

  it('바인딩 후 호출은 방·몬스터·변화를 그대로 핸들러에 위임한다', () => {
    const binding = createCreatureWanderedBinding()
    const handler = vi.fn<OnCreatureWandered>()

    binding.bind(handler)
    binding.onCreatureWandered(room, creature, arrived)

    expect(handler).toHaveBeenCalledTimes(1)
    expect(handler.mock.calls[0]?.[0]).toBe(room)
    expect(handler.mock.calls[0]?.[1]).toBe(creature)
    expect(handler.mock.calls[0]?.[2]).toBe(arrived)
  })

  it('바인딩 전 호출은 나중에 바인딩된 핸들러로 소급 전달되지 않는다', () => {
    const binding = createCreatureWanderedBinding()
    const handler = vi.fn<OnCreatureWandered>()

    binding.onCreatureWandered(room, creature, left)
    binding.bind(handler)

    expect(handler).not.toHaveBeenCalled()
  })

  it('bind를 두 번 부르면 조립 오류로 throw하고 첫 핸들러를 유지한다', () => {
    const binding = createCreatureWanderedBinding()
    const first = vi.fn<OnCreatureWandered>()
    const second = vi.fn<OnCreatureWandered>()

    binding.bind(first)

    expect(() => binding.bind(second)).toThrow(/조립 오류/)

    binding.onCreatureWandered(room, creature, left)
    expect(first).toHaveBeenCalledTimes(1)
    expect(second).not.toHaveBeenCalled()
  })

  it('onCreatureWandered 참조는 바인딩 전후로 동일하다', () => {
    const binding = createCreatureWanderedBinding()
    const before = binding.onCreatureWandered
    const handler = vi.fn<OnCreatureWandered>()

    binding.bind(handler)

    expect(binding.onCreatureWandered).toBe(before)
    before(room, creature, left)
    expect(handler).toHaveBeenCalledWith(room, creature, left)
  })

  it('슬롯마다 독립적인 바인딩 상태를 가진다', () => {
    const a = createCreatureWanderedBinding()
    const b = createCreatureWanderedBinding()
    const handler = vi.fn<OnCreatureWandered>()

    a.bind(handler)
    b.onCreatureWandered(room, creature, left)

    expect(handler).not.toHaveBeenCalled()
    expect(() => b.bind(vi.fn())).not.toThrow()
  })
})
