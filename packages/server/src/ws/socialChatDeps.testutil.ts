import { vi } from 'vitest'
import type { Character, ServerEvent } from 'shared'
import { createCombatRegistry } from '../combat/combatRegistry.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import type { SocialChatDeps } from './chatChannelDeps.js'
import { createChatSessionStore, noConnection, type ChatSessionStore } from './chatSessionState.js'
import { createConnectionContext, type ConnectionContext } from './connection.js'

/*
 * 소셜 채팅 deps 테스트 도우미 — 라우터 등록 테스트용 빈 묶음(`fakeSocialChatDeps`)과, 캐릭터 여럿·캐릭터별 합성
 * flags·연결 유무를 고른 핸들러 하네스(`socialChatHarness`)를 둔다. 이야기·대답·듣기거부 테스트가 공유한다.
 */

/** 빈 소셜 채팅 묶음 — 레지스트리는 비어 있고 연결은 항상 없다. 필드는 `overrides`로 바꾼다. */
export function fakeSocialChatDeps(overrides: Partial<SocialChatDeps> = {}): SocialChatDeps {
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
    ...overrides,
  }
}

export interface SocialChatHarnessOptions {
  /** 라이브 레지스트리에 이 순서로 등록할 캐릭터(`_id`·`name` 필수). */
  readonly characters: ReadonlyArray<Partial<Character> & { _id: string; name: string }>
  /** 캐릭터 id → 합성 P-flag hex. 없으면 빈 hex다. */
  readonly flags?: Readonly<Record<string, string>>
  /** 세션 연결이 없는(link-dead·미접속) 캐릭터 id. */
  readonly offline?: readonly string[]
}

/** 캐릭터 여럿을 라이브 등록하고 캐릭터마다 연결 객체를 둔 소셜 채팅 하네스. */
export function socialChatHarness(opts: SocialChatHarnessOptions) {
  const liveRegistry = createLiveCharacterRegistry()
  for (const c of opts.characters)
    liveRegistry.register({ character: makeCharacter(c), inventory: [] })
  const connections = new Map<string, ConnectionContext>()
  for (const c of opts.characters) connections.set(c._id, createConnectionContext())
  const offline = new Set(opts.offline ?? [])
  const sent: Array<[string, ServerEvent]> = []
  const flags: Record<string, string> = { ...opts.flags }
  const deps = fakeSocialChatDeps({
    liveRegistry,
    resolveActorFlags: (id) => flags[id] ?? '',
    resolveCharacterName: (id) => liveRegistry.get(id)?.character.name,
    sendToCharacter: vi.fn((id: string, event: ServerEvent) => {
      sent.push([id, event])
    }),
    resolveConnection: (id) => (offline.has(id) ? undefined : connections.get(id)),
  })
  /** 캐릭터의 연결 객체 — 하네스가 만든 것이다(오프라인이어도 객체는 있다). */
  const connectionOf = (id: string): ConnectionContext => {
    const connection = connections.get(id)
    if (connection === undefined) throw new Error(`no connection for ${id}`)
    return connection
  }
  /** 캐릭터의 연결 상태. */
  const stateOf = (id: string): ReturnType<ChatSessionStore['get']> =>
    deps.chatSessions.get(connectionOf(id))
  /** 같은 캐릭터가 새 연결로 다시 들어온 것처럼 연결 객체를 바꾼다. */
  const reconnect = (id: string) => {
    connections.set(id, createConnectionContext())
  }
  return { deps, liveRegistry, sent, flags, offline, connectionOf, stateOf, reconnect }
}

/** `error{rule_rejected}` 한 건 배열 — 핸들러 결과를 `normalizeHandlerEvents`로 편 값과 비교한다. */
export const ruleRejected = (message: string, id: string) => [
  { type: 'error', code: 'rule_rejected', message, correlationId: id },
]
