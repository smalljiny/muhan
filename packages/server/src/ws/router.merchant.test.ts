import { describe, it, expect, vi } from 'vitest'
import { dispatch, createCommandRegistry } from './router.js'
import type { ChannelPort } from './channelPort.js'
import type { PermissionPort } from './permissionPort.js'
import { actor, setupMerchant } from './handlers/merchantCommand.testutil.js'
import { MERCHANT_MESSAGES } from './merchantGates.js'

/**
 * 라우터 등록 — 몬스터 상점 명령 묶음(`deps.merchant`)이 주입되면 `item:merchant`가 몬스터 상점 핸들러로 디스패치된다.
 * 묶음이 없으면 미등록(unknown_type)으로 남는다. 핸들러 동작은 `handlers/merchantCommand.*.test.ts`가 고정한다.
 */

vi.mock('../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

const channelPort: ChannelPort = { deliver: () => {} }
const permission: PermissionPort = { check: () => true }

describe('createCommandRegistry — item:merchant', () => {
  it('merchant deps가 있으면 item:merchant를 등록한다', () => {
    const registry = createCommandRegistry(channelPort, { merchant: setupMerchant().merchantDeps })

    const result = dispatch(
      registry,
      { type: 'item:merchant', action: 'list', id: 'c1' },
      actor,
      permission,
    )

    expect(result.outcome).toBe('handled')
    expect(result.events).toEqual([
      {
        type: 'error',
        code: 'rule_rejected',
        message: MERCHANT_MESSAGES.listWho,
        correlationId: 'c1',
      },
    ])
  })

  it('없으면 unknown_type이다', () => {
    const result = dispatch(
      createCommandRegistry(channelPort),
      { type: 'item:merchant', action: 'list', id: 'c1' },
      actor,
      permission,
    )

    expect(result.outcome).toBe('rejected')
    expect(result.events[0]).toMatchObject({ type: 'error', code: 'unknown_type' })
  })
})
