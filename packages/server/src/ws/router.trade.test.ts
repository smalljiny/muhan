import { describe, it, expect } from 'vitest'
import { TRADE_TEXT } from 'shared'
import { dispatch, createCommandRegistry } from './router.js'
import type { ChannelPort } from './channelPort.js'
import type { PermissionPort } from './permissionPort.js'
import { ACTOR } from './handlers/itemHandler.testutil.js'
import { rejected, setupTrade, TRADE } from './handlers/trade.testutil.js'

/**
 * 라우터 등록 — 교환 명령 묶음(`deps.trade`)이 주입되면 `item:trade`가 교환 핸들러로 디스패치된다. 묶음이 없으면
 * 미등록(unknown_type)으로 남는다. 핸들러 동작은 `handlers/trade*.test.ts`가 고정한다.
 */

const channelPort: ChannelPort = { deliver: () => {} }
const permission: PermissionPort = { check: () => true }

describe('createCommandRegistry — item:trade', () => {
  it('trade deps가 있으면 item:trade를 등록한다', () => {
    const registry = createCommandRegistry(channelPort, {
      trade: setupTrade({ creatures: [] }).deps,
    })

    const result = dispatch(registry, TRADE, ACTOR, permission)

    expect(result.outcome).toBe('handled')
    expect(result.events).toEqual(rejected(TRADE_TEXT.notHere))
  })

  it('없으면 item:trade는 unknown_type이다', () => {
    const result = dispatch(createCommandRegistry(channelPort), TRADE, ACTOR, permission)

    expect(result.outcome).toBe('rejected')
    expect(result.events[0]).toMatchObject({ type: 'error', code: 'unknown_type' })
  })
})
