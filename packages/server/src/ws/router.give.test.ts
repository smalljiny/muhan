import { describe, it, expect } from 'vitest'
import type { ClientCommand } from 'shared'
import { GIVE_TEXT } from '../items/give.js'
import { dispatch, createCommandRegistry } from './router.js'
import type { ChannelPort } from './channelPort.js'
import type { PermissionPort } from './permissionPort.js'
import { setupGive } from './handlers/give.testutil.js'
import { ACTOR } from './handlers/itemHandler.testutil.js'

/**
 * 라우터 등록 — 줘 명령 묶음(`deps.give`)이 주입되면 `item:give`·`item:giveGold`가 줘 핸들러로 디스패치된다.
 * 묶음이 없으면 둘 다 미등록(unknown_type)으로 남는다. 핸들러 동작은 `handlers/give*.test.ts`가 고정한다.
 */

const channelPort: ChannelPort = { deliver: () => {} }
const permission: PermissionPort = { check: () => true }

// 행위자 소지품이 비어 있어 물건 지목 1단계에서 거부된다 — 핸들러에 닿았는지만 본다.
const GIVE: ClientCommand = { type: 'item:give', target: '장검', recipient: '철수', id: 'g1' }
// 행위자 금화(100)보다 많아 첫 게이트에서 거부된다.
const GIVE_GOLD: ClientCommand = {
  type: 'item:giveGold',
  amount: 1000,
  recipient: '철수',
  id: 'gg1',
}

describe('createCommandRegistry — item:give·item:giveGold', () => {
  it('give deps가 있으면 item:give를 등록한다', () => {
    const registry = createCommandRegistry(channelPort, { give: setupGive().deps })

    const result = dispatch(registry, GIVE, ACTOR, permission)

    expect(result.outcome).toBe('handled')
    expect(result.events).toEqual([
      { type: 'error', code: 'rule_rejected', message: GIVE_TEXT.notCarried, correlationId: 'g1' },
    ])
  })

  it('give deps가 있으면 item:giveGold를 등록한다', () => {
    const registry = createCommandRegistry(channelPort, { give: setupGive().deps })

    const result = dispatch(registry, GIVE_GOLD, ACTOR, permission)

    expect(result.outcome).toBe('handled')
    expect(result.events).toEqual([
      {
        type: 'error',
        code: 'rule_rejected',
        message: GIVE_TEXT.insufficientGold,
        correlationId: 'gg1',
      },
    ])
  })

  it.each([GIVE, GIVE_GOLD])('없으면 $type은 unknown_type이다', (command) => {
    const result = dispatch(createCommandRegistry(channelPort), command, ACTOR, permission)

    expect(result.outcome).toBe('rejected')
    expect(result.events[0]).toMatchObject({ type: 'error', code: 'unknown_type' })
  })
})
