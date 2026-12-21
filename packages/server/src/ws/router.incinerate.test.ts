import { describe, it, expect } from 'vitest'
import type { ClientCommand } from 'shared'
import { INCINERATE_TEXT } from '../items/incinerate.js'
import { dispatch, createCommandRegistry } from './router.js'
import type { ChannelPort } from './channelPort.js'
import type { PermissionPort } from './permissionPort.js'
import { setupIncinerate } from './handlers/incinerate.testutil.js'
import { ACTOR } from './handlers/itemHandler.testutil.js'

/**
 * 라우터 등록 — 태워 명령 묶음(`deps.incinerate`)이 주입되면 `item:incinerate`가 태워 핸들러로 디스패치된다.
 * 묶음이 없으면 미등록(unknown_type)으로 남는다. 핸들러 동작은 `handlers/incinerate*.test.ts`가 고정한다.
 */

const channelPort: ChannelPort = { deliver: () => {} }
const permission: PermissionPort = { check: () => true }

// 행위자 소지품이 비어 있어 물건 지목 단계에서 거부된다 — 핸들러에 닿았는지만 본다.
const BURN: ClientCommand = { type: 'item:incinerate', target: '사과', id: 'b1' }

describe('createCommandRegistry — item:incinerate', () => {
  it('incinerate deps가 있으면 item:incinerate를 등록한다', () => {
    const registry = createCommandRegistry(channelPort, { incinerate: setupIncinerate().deps })

    const result = dispatch(registry, BURN, ACTOR, permission)

    expect(result.outcome).toBe('handled')
    expect(result.events).toEqual([
      {
        type: 'error',
        code: 'rule_rejected',
        message: INCINERATE_TEXT.notCarried,
        correlationId: 'b1',
      },
    ])
  })

  it('없으면 item:incinerate는 unknown_type이다', () => {
    const result = dispatch(createCommandRegistry(channelPort), BURN, ACTOR, permission)

    expect(result.outcome).toBe('rejected')
    expect(result.events[0]).toMatchObject({ type: 'error', code: 'unknown_type' })
  })
})
