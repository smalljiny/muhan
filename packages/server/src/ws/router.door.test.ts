import { describe, it, expect, vi } from 'vitest'
import { dispatch, createCommandRegistry } from './router.js'
import type { ChannelPort } from './channelPort.js'
import type { PermissionPort } from './permissionPort.js'
import { actor, setupItemUse } from './handlers/itemUse.testutil.js'
import { createPickCooldowns } from './pickCooldowns.js'

/**
 * 라우터 등록 — 문 명령 묶음(`deps.door`)이 주입되면 `world:door`가 문 핸들러로 디스패치된다. 묶음이 없으면
 * 미등록(unknown_type)으로 남는다. 핸들러 동작은 `handlers/doorCommand.test.ts`가 고정한다.
 */

vi.mock('../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

const channelPort: ChannelPort = { deliver: () => {} }
const permission: PermissionPort = { check: () => true }

describe('createCommandRegistry — world:door', () => {
  it('door deps가 있으면 world:door를 등록한다', () => {
    const h = setupItemUse()
    const registry = createCommandRegistry(channelPort, {
      door: { ...h.itemDeps, pickCooldowns: createPickCooldowns() },
    })

    const result = dispatch(
      registry,
      { type: 'world:door', action: 'open', exit: '', id: 'c1' },
      actor,
      permission,
    )

    expect(result.outcome).toBe('handled')
    expect(result.events).toEqual([
      {
        type: 'error',
        code: 'rule_rejected',
        message: '무엇을 열고 싶으세요?',
        correlationId: 'c1',
      },
    ])
  })

  it('없으면 unknown_type이다', () => {
    const result = dispatch(
      createCommandRegistry(channelPort),
      { type: 'world:door', action: 'open', exit: '문', id: 'c1' },
      actor,
      permission,
    )

    expect(result.outcome).toBe('rejected')
    expect(result.events[0]).toMatchObject({ type: 'error', code: 'unknown_type' })
  })
})
