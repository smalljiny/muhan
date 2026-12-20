import { describe, it, expect, vi } from 'vitest'
import { dispatch, createCommandRegistry } from './router.js'
import type { ChannelPort } from './channelPort.js'
import type { PermissionPort } from './permissionPort.js'
import type { ActorContext } from './actorContext.js'
import type { RecallHandlerDeps } from './movementCommandDeps.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { createCombatRegistry } from '../combat/combatRegistry.js'
import { makeRoomViewSources } from '../world/roomFixtures.testutil.js'
import { noopReleaseStealth } from '../world/tryMove.js'

/**
 * 라우터 등록 — 귀환 묶음(`deps.recall`)이 주입되면 `world:recall`이 귀환 핸들러로 디스패치된다. 묶음이 없으면
 * 미등록(unknown_type)으로 남는다. 핸들러 동작은 `handlers/recall.test.ts`가 고정한다.
 */

const channelPort: ChannelPort = { deliver: () => {} }
const permission: PermissionPort = { check: () => true }
const actor: ActorContext = { accountId: 'acct-1', characterId: 'char-1' }

function recallDeps(): RecallHandlerDeps {
  return {
    ...makeRoomViewSources(),
    liveRegistry: createLiveCharacterRegistry(),
    combatRegistry: createCombatRegistry(),
    tryMoveDeps: {
      resolveRoom: () => undefined,
      currentHour: () => 12,
      broadcastLeave: vi.fn(),
      broadcastJoin: vi.fn(),
      onRoomEntered: vi.fn(),
      onRoomLeft: vi.fn(),
      stealthRng: vi.fn(() => 1),
      releaseStealth: noopReleaseStealth,
    },
    markCharacterDirty: vi.fn(),
    sendToRoom: vi.fn(),
    now: () => 1,
    logger: { error: vi.fn() },
  }
}

describe('createCommandRegistry — world:recall', () => {
  it('recall deps가 있으면 world:recall을 등록한다', () => {
    const registry = createCommandRegistry(channelPort, { recall: recallDeps() })

    const result = dispatch(registry, { type: 'world:recall', id: 'r1' }, actor, permission)

    // 라이브 미등록 캐릭터라 핸들러가 internal로 답한다 — 라우터 거부(unknown_type)가 아니다.
    expect(result.outcome).toBe('handled')
    expect(result.events).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'r1' }),
    ])
  })

  it('없으면 unknown_type이다', () => {
    const result = dispatch(
      createCommandRegistry(channelPort),
      { type: 'world:recall', id: 'r1' },
      actor,
      permission,
    )

    expect(result.outcome).toBe('rejected')
    expect(result.events[0]).toMatchObject({ type: 'error', code: 'unknown_type' })
  })
})
