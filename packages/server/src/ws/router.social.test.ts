import { describe, it, expect, vi } from 'vitest'
import { dispatch, createCommandRegistry } from './router.js'
import type { ChannelPort } from './channelPort.js'
import type { PermissionPort } from './permissionPort.js'
import type { ActorContext } from './actorContext.js'
import type { SocialChatDeps } from './chatChannelDeps.js'
import { createChatSessionStore, noConnection } from './chatSessionState.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { createCombatRegistry } from '../combat/combatRegistry.js'

/**
 * 라우터 등록 — 소셜 채팅 묶음(`deps.social`)이 주입되면 `chat:global`이 전역 채널 핸들러로 디스패치된다. 묶음이
 * 없으면 미등록(unknown_type)이다. 핸들러 동작은 `handlers/globalChat.test.ts`가 고정한다.
 */

const channelPort: ChannelPort = { deliver: () => {} }
const permission: PermissionPort = { check: () => true }
const actor: ActorContext = { accountId: 'acct-1', characterId: 'char-1' }
const command = { type: 'chat:global', channel: 'broadcast', text: '안녕', id: 'g1' }

function socialDeps(): SocialChatDeps {
  return {
    liveRegistry: createLiveCharacterRegistry(),
    combatRegistry: createCombatRegistry(),
    resolveActorFlags: () => '',
    resolveCharacterName: () => undefined,
    now: () => 1,
    markCharacterDirty: vi.fn(),
    sendToCharacter: vi.fn(),
    logger: { error: vi.fn() },
    resolveConnection: noConnection,
    chatSessions: createChatSessionStore(),
  }
}

describe('createCommandRegistry — chat:global', () => {
  it('social deps가 있으면 chat:global을 등록한다', () => {
    const registry = createCommandRegistry(channelPort, { social: socialDeps() })

    const result = dispatch(registry, command, actor, permission)

    // 라이브 미등록 캐릭터라 핸들러가 internal로 답한다 — 라우터 거부(unknown_type)가 아니다.
    expect(result.outcome).toBe('handled')
    expect(result.events).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'g1' }),
    ])
  })

  it('없으면 unknown_type이다', () => {
    const result = dispatch(createCommandRegistry(channelPort), command, actor, permission)

    expect(result.outcome).toBe('rejected')
    expect(result.events[0]).toMatchObject({ type: 'error', code: 'unknown_type' })
  })
})
