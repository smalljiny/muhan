import { describe, it, expect, vi } from 'vitest'
import { dispatch, createCommandRegistry } from './router.js'
import type { ChannelPort } from './channelPort.js'
import type { PermissionPort } from './permissionPort.js'
import { actor, setupShop } from './handlers/shopCommand.testutil.js'
import { SHOP_MESSAGES } from './shopGates.js'

/**
 * 라우터 등록 — 상점 명령 묶음(`deps.shop`)이 주입되면 `item:shop`이 상점 핸들러로 디스패치된다. 묶음이 없으면
 * 미등록(unknown_type)으로 남는다. 핸들러 동작은 `handlers/shopCommand.*.test.ts`가 고정한다.
 */

vi.mock('../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

const channelPort: ChannelPort = { deliver: () => {} }
const permission: PermissionPort = { check: () => true }

describe('createCommandRegistry — item:shop', () => {
  it('shop deps가 있으면 item:shop을 등록한다', () => {
    const registry = createCommandRegistry(channelPort, { shop: setupShop().shopDeps })

    const result = dispatch(
      registry,
      { type: 'item:shop', action: 'list', id: 'c1' },
      actor,
      permission,
    )

    expect(result.outcome).toBe('handled')
    expect(result.events).toEqual([
      {
        type: 'error',
        code: 'rule_rejected',
        message: SHOP_MESSAGES.notShop,
        correlationId: 'c1',
      },
    ])
  })

  it('없으면 unknown_type이다', () => {
    const result = dispatch(
      createCommandRegistry(channelPort),
      { type: 'item:shop', action: 'list', id: 'c1' },
      actor,
      permission,
    )

    expect(result.outcome).toBe('rejected')
    expect(result.events[0]).toMatchObject({ type: 'error', code: 'unknown_type' })
  })
})
