import { describe, it, expect } from 'vitest'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { dispatch, createCommandRegistry } from './router.js'
import type { ChannelPort } from './channelPort.js'
import type { PermissionPort } from './permissionPort.js'
import { ACTOR, setupItemHandler } from './handlers/itemHandler.testutil.js'

/**
 * 라우터 등록 — 아이템 명령 공용 묶음(`deps.item`)이 주입되면 `equipment:list`가 장비 조회 핸들러로 디스패치된다.
 * 묶음이 없으면 미등록(unknown_type)으로 남는다. 핸들러 동작은 `handlers/equipment.test.ts`가 고정한다.
 */

const channelPort: ChannelPort = { deliver: () => {} }
const permission: PermissionPort = { check: () => true }

describe('createCommandRegistry — equipment:list', () => {
  it('deps.item이 있으면 equipment:list를 장비 조회 핸들러로 디스패치한다', () => {
    const h = setupItemHandler({
      inventory: [makeObjectInstance({ name: '투구', equipped: true, slot: 6 })],
    })
    const registry = createCommandRegistry(channelPort, { item: h.deps })

    const result = dispatch(registry, { type: 'equipment:list', id: 'c1' }, ACTOR, permission)

    expect(result.outcome).toBe('handled')
    expect(result.events).toMatchObject([{ type: 'inventory:snapshot', reason: 'equipment' }])
  })

  it('deps.item이 없으면 equipment:list는 미등록이다', () => {
    const result = dispatch(
      createCommandRegistry(channelPort),
      { type: 'equipment:list', id: 'c1' },
      ACTOR,
      permission,
    )

    expect(result).toMatchObject({ outcome: 'rejected', events: [{ code: 'unknown_type' }] })
  })
})
