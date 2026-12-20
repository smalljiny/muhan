import { describe, it, expect, vi } from 'vitest'
import { dispatch, createCommandRegistry } from './router.js'
import type { ChannelPort } from './channelPort.js'
import type { PermissionPort } from './permissionPort.js'
import type { ActorContext } from './actorContext.js'
import type { PrepareHandlerDeps } from './movementCommandDeps.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'

/**
 * 라우터 등록 — 경계 묶음(`deps.prepare`)이 주입되면 `world:prepare`가 경계 핸들러로 디스패치된다. 묶음이 없으면
 * 미등록(unknown_type)으로 남는다. 핸들러 동작은 `handlers/prepare.test.ts`가 고정한다.
 */

const channelPort: ChannelPort = { deliver: () => {} }
const permission: PermissionPort = { check: () => true }
const actor: ActorContext = { accountId: 'acct-1', characterId: 'char-1' }

function prepareDeps(): PrepareHandlerDeps {
  return {
    liveRegistry: createLiveCharacterRegistry(),
    tryMoveDeps: { resolveRoom: () => undefined },
    markCharacterDirty: vi.fn(),
    sendToRoom: vi.fn(),
    resolveCharacterName: () => undefined,
    resolveActorFlags: () => '',
    now: () => 1,
    logger: { error: vi.fn() },
  }
}

describe('createCommandRegistry — world:prepare', () => {
  it('prepare deps가 있으면 world:prepare를 등록한다', () => {
    const registry = createCommandRegistry(channelPort, { prepare: prepareDeps() })

    const result = dispatch(registry, { type: 'world:prepare', id: 'p1' }, actor, permission)

    // 라이브 미등록 캐릭터라 핸들러가 internal로 답한다 — 라우터 거부(unknown_type)가 아니다.
    expect(result.outcome).toBe('handled')
    expect(result.events).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'p1' }),
    ])
  })

  it('없으면 unknown_type이다', () => {
    const result = dispatch(
      createCommandRegistry(channelPort),
      { type: 'world:prepare', id: 'p1' },
      actor,
      permission,
    )

    expect(result.outcome).toBe('rejected')
    expect(result.events[0]).toMatchObject({ type: 'error', code: 'unknown_type' })
  })
})
