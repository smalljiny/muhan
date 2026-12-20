import { describe, it, expect } from 'vitest'
import { dispatch, createCommandRegistry } from './router.js'
import type { ChannelPort } from './channelPort.js'
import type { PermissionPort } from './permissionPort.js'
import { actor, setupBank } from './handlers/bankCommand.testutil.js'
import { BANK_MESSAGES } from './bankGates.js'

/**
 * 라우터 등록 — 은행 명령 묶음(`deps.bank`)이 주입되면 `item:bank`가 은행 핸들러로 디스패치된다. 묶음이 없으면
 * 미등록(unknown_type)으로 남는다. 핸들러 동작은 `handlers/bankCommand.*.test.ts`가 고정한다.
 */

const channelPort: ChannelPort = { deliver: () => {} }
const permission: PermissionPort = { check: () => true }

describe('createCommandRegistry — item:bank', () => {
  it('bank deps가 있으면 item:bank를 등록한다', () => {
    const registry = createCommandRegistry(channelPort, {
      bank: setupBank({ bankRoom: false }).deps,
    })

    const result = dispatch(
      registry,
      { type: 'item:bank', action: 'balance', id: 'b1' },
      actor,
      permission,
    )

    expect(result.outcome).toBe('handled')
    expect(result.events).toEqual([
      {
        type: 'error',
        code: 'rule_rejected',
        message: BANK_MESSAGES.notBank,
        correlationId: 'b1',
      },
    ])
  })

  it('없으면 unknown_type이다', () => {
    const result = dispatch(
      createCommandRegistry(channelPort),
      { type: 'item:bank', action: 'balance', id: 'b1' },
      actor,
      permission,
    )

    expect(result.outcome).toBe('rejected')
    expect(result.events[0]).toMatchObject({ type: 'error', code: 'unknown_type' })
  })
})
