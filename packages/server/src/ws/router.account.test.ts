import { describe, it, expect } from 'vitest'
import { dispatch, createCommandRegistry } from './router.js'
import type { ChannelPort } from './channelPort.js'
import type { PermissionPort } from './permissionPort.js'
import type { ActorContext } from './actorContext.js'
import type { QuitHandlerDeps, SaveHandlerDeps } from './accountCommandDeps.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { createCombatRegistry } from '../combat/combatRegistry.js'

/**
 * 라우터 등록 — 끝 묶음(`deps.quit`)이 주입되면 `session:quit`이 끝 핸들러로 디스패치된다. 묶음이 없으면
 * 미등록(unknown_type)으로 남는다. 핸들러 동작은 `handlers/quit.test.ts`가 고정한다.
 */

const channelPort: ChannelPort = { deliver: () => {} }
const permission: PermissionPort = { check: () => true }
const actor: ActorContext = { accountId: 'acct-1', characterId: 'char-1' }

function quitDeps(): QuitHandlerDeps {
  return {
    liveRegistry: createLiveCharacterRegistry(),
    combatRegistry: createCombatRegistry(),
    tryMoveDeps: { resolveRoom: () => undefined },
    now: () => 1,
  }
}

describe('createCommandRegistry — session:quit', () => {
  it('quit deps가 있으면 session:quit을 등록한다', () => {
    const registry = createCommandRegistry(channelPort, { quit: quitDeps() })

    const result = dispatch(registry, { type: 'session:quit', id: 'q1' }, actor, permission)

    // 라이브 미등록 캐릭터라 핸들러가 internal로 답한다 — 라우터 거부(unknown_type)가 아니다.
    expect(result.outcome).toBe('handled')
    expect(result.events).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'q1' }),
    ])
  })

  it('없으면 unknown_type이다', () => {
    const result = dispatch(
      createCommandRegistry(channelPort),
      { type: 'session:quit', id: 'q1' },
      actor,
      permission,
    )

    expect(result.outcome).toBe('rejected')
    expect(result.events[0]).toMatchObject({ type: 'error', code: 'unknown_type' })
  })
})

function saveDeps(): SaveHandlerDeps {
  return {
    liveRegistry: createLiveCharacterRegistry(),
    combatRegistry: createCombatRegistry(),
    markCharacterDirty: () => {},
  }
}

describe('createCommandRegistry — character:save', () => {
  it('save deps가 있으면 character:save를 등록한다', () => {
    const registry = createCommandRegistry(channelPort, { save: saveDeps() })

    const result = dispatch(registry, { type: 'character:save', id: 's1' }, actor, permission)

    // 라이브 미등록 캐릭터라 핸들러가 internal로 답한다 — 라우터 거부(unknown_type)가 아니다.
    expect(result.outcome).toBe('handled')
    expect(result.events).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 's1' }),
    ])
  })

  it('없으면 unknown_type이다', () => {
    const result = dispatch(
      createCommandRegistry(channelPort),
      { type: 'character:save', id: 's1' },
      actor,
      permission,
    )

    expect(result.outcome).toBe('rejected')
    expect(result.events[0]).toMatchObject({ type: 'error', code: 'unknown_type' })
  })
})
