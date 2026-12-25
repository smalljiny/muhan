import { describe, it, expect } from 'vitest'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { SHARP, WIELD } from '../items/taxonomy.js'
import { dispatch, createCommandRegistry } from './router.js'
import type { ChannelPort } from './channelPort.js'
import type { PermissionPort } from './permissionPort.js'
import { ACTOR, setupItemHandler } from './handlers/itemHandler.testutil.js'

/**
 * 라우터 등록 — 아이템 명령 공용 묶음(`deps.item`)이 주입되면 `item:wield`가 무장 핸들러로 디스패치된다. 묶음이
 * 없으면 미등록(unknown_type)으로 남는다. 핸들러 동작은 `handlers/wield.test.ts`가 고정한다.
 */

const channelPort: ChannelPort = { deliver: () => {} }
const permission: PermissionPort = { check: () => true }
const SWORD_ID = '650000000000000000000d21'

describe('createCommandRegistry — item:wield', () => {
  it('deps.item이 있으면 item:wield를 무장 핸들러로 디스패치한다', () => {
    const h = setupItemHandler({
      inventory: [
        makeObjectInstance({
          _id: SWORD_ID,
          name: '장검',
          keys: ['장검'],
          type: SHARP,
          wearflag: WIELD,
          ndice: 1,
          sdice: 10,
          shotsmax: 10,
          shotscur: 10,
        }),
      ],
    })
    const registry = createCommandRegistry(channelPort, { item: h.deps })

    const result = dispatch(
      registry,
      { type: 'item:wield', target: '장검', id: 'c1' },
      ACTOR,
      permission,
    )

    expect(result.outcome).toBe('handled')
    expect(result.events.map((event) => event.type)).toEqual(['inventory:updated', 'item:equipped'])
  })

  it('deps.item이 없으면 item:wield는 미등록이다', () => {
    const result = dispatch(
      createCommandRegistry(channelPort),
      { type: 'item:wield', target: '장검', id: 'c1' },
      ACTOR,
      permission,
    )

    expect(result).toMatchObject({ outcome: 'rejected', events: [{ code: 'unknown_type' }] })
  })
})
