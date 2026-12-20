import { describe, expect, it } from 'vitest'
import type { CastHandlerDeps } from './handlers/combatHandlerDeps.js'
import { assembleSocialChatDeps } from './chatChannelDeps.js'
import { noConnection, type ResolveConnection } from './chatSessionState.js'

/**
 * 소셜 채팅 묶음 조립 — 시전 deps 유래 필드는 받은 인스턴스를 참조 그대로 싣고(#3, `teachDeps.ts` 선례),
 * 연결 리졸버도 그대로 싣는다. 채팅 상태 저장소는 조립 1회에 하나 만든다.
 */

function fakeCastDeps(): CastHandlerDeps {
  return {
    liveRegistry: { get: () => undefined, register: () => {}, list: () => [] },
    combatRegistry: { get: () => undefined, register: () => {} },
    resolveActorFlags: () => '',
    resolveCharacterName: () => undefined,
    now: () => 0,
    markCharacterDirty: () => {},
    sendToCharacter: () => {},
    logger: { error: () => {} },
  } as unknown as CastHandlerDeps
}

describe('assembleSocialChatDeps', () => {
  it('시전 deps 유래 필드는 입력과 같은 인스턴스다', () => {
    const castDeps = fakeCastDeps()
    const social = assembleSocialChatDeps(castDeps, noConnection)
    expect(social.liveRegistry).toBe(castDeps.liveRegistry)
    expect(social.combatRegistry).toBe(castDeps.combatRegistry)
    expect(social.resolveActorFlags).toBe(castDeps.resolveActorFlags)
    expect(social.resolveCharacterName).toBe(castDeps.resolveCharacterName)
    expect(social.now).toBe(castDeps.now)
    expect(social.markCharacterDirty).toBe(castDeps.markCharacterDirty)
    expect(social.sendToCharacter).toBe(castDeps.sendToCharacter)
    expect(social.logger).toBe(castDeps.logger)
  })

  it('resolveConnection은 넘긴 리졸버와 같은 인스턴스다', () => {
    const resolveConnection: ResolveConnection = () => undefined
    expect(assembleSocialChatDeps(fakeCastDeps(), resolveConnection).resolveConnection).toBe(
      resolveConnection,
    )
  })

  it('조립마다 채팅 상태 저장소를 하나 새로 만든다', () => {
    const castDeps = fakeCastDeps()
    const a = assembleSocialChatDeps(castDeps, noConnection)
    const b = assembleSocialChatDeps(castDeps, noConnection)
    expect(a.chatSessions).toBeDefined()
    expect(a.chatSessions).not.toBe(b.chatSessions)
  })

  it('은신 해제 헬퍼를 싣지 않는다(잡담·환호는 은신을 풀지 않는다)', () => {
    const social = assembleSocialChatDeps(fakeCastDeps(), noConnection)
    expect(Object.keys(social).some((k) => /stealth/i.test(k))).toBe(false)
  })
})
