import { describe, expect, it } from 'vitest'
import { createConnectionContext } from './connection.js'
import type { SessionBinding } from './sessionRegistry.js'
import {
  createChatSessionStore,
  createResolveLiveConnection,
  noConnection,
} from './chatSessionState.js'

/**
 * 접속 단위 채팅 상태(D9) — 거부 목록·대답 상대·마지막 전역 발화 시각은 연결 객체에 묶인다. 같은 캐릭터라도
 * 새 연결이면 빈 상태다(원본 접속 구조체·fd 배열, 재접속하면 초기화).
 */

describe('createChatSessionStore', () => {
  it('새 연결의 상태는 빈 기본값이다', () => {
    const store = createChatSessionStore()
    expect(store.get(createConnectionContext())).toEqual({
      ignored: [],
      replyTo: null,
      lastGlobalAt: null,
    })
  })

  it('update는 새 객체를 저장하고 이전 객체는 바뀌지 않는다', () => {
    const store = createChatSessionStore()
    const ctx = createConnectionContext()
    const before = store.get(ctx)
    const after = store.update(ctx, { lastGlobalAt: 100 })
    expect(after).not.toBe(before)
    expect(before).toEqual({ ignored: [], replyTo: null, lastGlobalAt: null })
    expect(store.get(ctx)).toEqual({ ignored: [], replyTo: null, lastGlobalAt: 100 })
    expect(store.get(ctx)).toBe(after)
  })

  it('update는 패치하지 않은 필드를 유지한다', () => {
    const store = createChatSessionStore()
    const ctx = createConnectionContext()
    store.update(ctx, { replyTo: 'char-b' })
    store.update(ctx, { lastGlobalAt: 5 })
    expect(store.get(ctx)).toEqual({ ignored: [], replyTo: 'char-b', lastGlobalAt: 5 })
  })

  it('서로 다른 연결은 상태를 공유하지 않는다', () => {
    const store = createChatSessionStore()
    const a = createConnectionContext()
    const b = createConnectionContext()
    store.update(a, { lastGlobalAt: 7, ignored: ['철수'] })
    expect(store.get(b)).toEqual({ ignored: [], replyTo: null, lastGlobalAt: null })
  })

  it('같은 캐릭터라도 새 연결 객체이면 빈 상태다(D9)', () => {
    const store = createChatSessionStore()
    const first = createConnectionContext()
    store.update(first, { lastGlobalAt: 9, replyTo: 'char-x' })
    const reconnected = createConnectionContext()
    expect(store.get(reconnected)).toEqual({ ignored: [], replyTo: null, lastGlobalAt: null })
  })
})

describe('createResolveLiveConnection', () => {
  const connection = createConnectionContext()
  const binding = (link: SessionBinding['link']): SessionBinding => ({
    characterId: 'char-a',
    accountId: 'acct-a',
    connection,
    link,
    graceTimer: null,
  })

  it('live 바인딩이면 그 연결을 돌려준다', () => {
    const resolve = createResolveLiveConnection({ get: () => binding('live') })
    expect(resolve('char-a')).toBe(connection)
  })

  it('link-dead 바인딩이면 undefined다', () => {
    const resolve = createResolveLiveConnection({ get: () => binding('link-dead') })
    expect(resolve('char-a')).toBeUndefined()
  })

  it('미등록이면 undefined다', () => {
    const resolve = createResolveLiveConnection({ get: () => undefined })
    expect(resolve('char-a')).toBeUndefined()
  })

  it('noConnection은 항상 undefined다', () => {
    expect(noConnection('char-a')).toBeUndefined()
  })
})
