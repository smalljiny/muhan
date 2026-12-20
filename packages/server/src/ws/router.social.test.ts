import { describe, it, expect } from 'vitest'
import { dispatch, createCommandRegistry } from './router.js'
import type { ChannelPort } from './channelPort.js'
import type { PermissionPort } from './permissionPort.js'
import type { ActorContext } from './actorContext.js'
import { fakeSocialChatDeps } from './socialChatDeps.testutil.js'

/**
 * 라우터 등록 — 소셜 채팅 묶음(`deps.social`)이 주입되면 `chat:global`·`chat:tell`·`chat:reply`·`chat:ignore`가
 * 소셜 핸들러로 디스패치된다. 묶음이 없으면 미등록(unknown_type)이다. 핸들러 동작은 `handlers/globalChat.test.ts`·
 * `handlers/tell.test.ts`·`handlers/ignore.test.ts`가 고정한다.
 */

const channelPort: ChannelPort = { deliver: () => {} }
const permission: PermissionPort = { check: () => true }
const actor: ActorContext = { accountId: 'acct-1', characterId: 'char-1' }

/**
 * 명령별 등록 확인 표 — 빈 묶음(라이브 미등록·연결 없음)에서 핸들러가 내는 첫 응답. 라우터 거부(unknown_type)가
 * 아니라 핸들러가 답했다는 것만 본다.
 */
const cases = [
  [
    'chat:global',
    { type: 'chat:global', channel: 'broadcast', text: '안녕', id: 'c1' },
    'internal',
  ],
  ['chat:tell', { type: 'chat:tell', target: '철수', text: '안녕', id: 'c1' }, 'internal'],
  ['chat:reply', { type: 'chat:reply', text: '안녕', id: 'c1' }, 'internal'],
  ['chat:ignore', { type: 'chat:ignore', id: 'c1' }, 'internal'],
] as const

describe('createCommandRegistry — 소셜 채팅', () => {
  it.each(cases)('social deps가 있으면 %s를 등록한다', (_type, command, code) => {
    const registry = createCommandRegistry(channelPort, { social: fakeSocialChatDeps() })

    const result = dispatch(registry, command, actor, permission)

    expect(result.outcome).toBe('handled')
    expect(result.events).toEqual([
      expect.objectContaining({ type: 'error', code, correlationId: 'c1' }),
    ])
  })

  it.each(cases)('없으면 %s는 unknown_type이다', (_type, command) => {
    const result = dispatch(createCommandRegistry(channelPort), command, actor, permission)

    expect(result.outcome).toBe('rejected')
    expect(result.events[0]).toMatchObject({ type: 'error', code: 'unknown_type' })
  })
})
