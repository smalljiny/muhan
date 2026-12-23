import { describe, expect, it, vi } from 'vitest'
import type { Character, ServerEvent } from 'shared'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import type { LiveCharacter } from '../world/liveCharacterRegistry.js'
import type { MailStore } from '../mail/mailStore.js'
import type { StoredMemo } from '../memo/memoStore.js'
import { fakeMemoStore } from './handlers/memo.testutil.js'
import { withEntryWirings } from './liveWorldEntryWiring.js'
import type { LiveWorldWiring } from './liveWorldWiring.js'
import { withMailNotice } from './mailNoticeWiring.js'
import { createSendToCharacter } from './roomChannelPortAssembly.js'
import type { SessionBinding } from './sessionRegistry.js'

/**
 * 접속 편지 알림 감싸기(post-office-mail D5, 원본 `init_ply` `player.c:251-253`) — 새 배치에서 우편함이
 * 비어 있지 않으면 본인에게 `mail:waiting`을 한 번 보낸다. rebind·조회 실패·조회 중 연결 종료는 보내지 않는다.
 */

const ch = (id: string, over: Partial<Character> = {}) =>
  makeCharacter({ _id: id, name: `이름${id}`, ...over })
const live = (character: Character): LiveCharacter => ({ character, inventory: [] })

/** 수동으로 푸는 Promise — 조회가 풀리는 시점을 테스트가 정한다. */
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

/** 마이크로태스크를 비워 조회 뒤 이어지는 송신 판정이 끝나게 한다. */
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

/** 진짜 레지스트리 위의 가짜 라이브 월드 묶음 — 내부 `place`는 등록한다. */
function setup(present: readonly Character[] = [], opts: { withStore?: boolean } = {}) {
  const liveRegistry = createLiveCharacterRegistry()
  for (const c of present) liveRegistry.register(live(c))
  const received: { id: string; event: ServerEvent }[] = []
  const order: string[] = []
  const sendToCharacter = vi.fn((id: string, event: ServerEvent) => {
    order.push(`send:${event.type}`)
    received.push({ id, event })
    return true
  })
  const logger = { error: vi.fn(), warn: vi.fn() }
  const innerPlace = vi.fn((l: LiveCharacter) => {
    order.push('place')
    const existing = liveRegistry.get(l.character._id)
    if (existing !== undefined) return existing
    liveRegistry.register(l)
    return l
  })
  const pending = deferred<boolean>()
  const hasLetters = vi.fn((_id: string) => {
    order.push('hasLetters')
    return pending.promise
  })
  const mailStore = { hasLetters } as unknown as MailStore
  const castDeps = { liveRegistry, sendToCharacter, logger }
  const entry = { hydrate: vi.fn(), place: innerPlace, release: vi.fn() }
  const binding = { entry, resolveRoom: vi.fn(), now: vi.fn() }
  const lifecyclePort = { onSessionEnd: vi.fn() }
  const getDeps = { resolveActorFlags: vi.fn() }
  const wiring = {
    liveWorldBinding: binding,
    lifecyclePort,
    castDeps,
    resolveRoom: vi.fn(),
    getDeps,
    ...(opts.withStore === false ? {} : { mailStore }),
  } as unknown as LiveWorldWiring
  return {
    wiring,
    liveRegistry,
    received,
    order,
    logger,
    innerPlace,
    hasLetters,
    pending,
    entry,
    binding,
    lifecyclePort,
    getDeps,
    castDeps,
  }
}

const waiting = (received: readonly { id: string; event: ServerEvent }[]) =>
  received.filter((r) => r.event.type === 'mail:waiting')

describe('withMailNotice — 새 배치', () => {
  it('편지가 있으면 내부 place 뒤 조회가 풀린 다음 본인에게만 mail:waiting 1회를 보낸다', async () => {
    const s = setup([ch('a')])
    const wrapped = withMailNotice(s.wiring)
    const newcomer = live(ch('n'))

    const placed = wrapped.liveWorldBinding.entry.place(newcomer)

    expect(placed).toBe(newcomer)
    expect(s.order).toEqual(['place', 'hasLetters'])
    expect(s.hasLetters).toHaveBeenCalledWith('n')
    expect(s.received).toEqual([])

    s.pending.resolve(true)
    await flush()

    expect(s.received).toEqual([{ id: 'n', event: { type: 'mail:waiting' } }])
  })

  it('편지가 없으면 보내지 않는다', async () => {
    const s = setup()
    const wrapped = withMailNotice(s.wiring)
    wrapped.liveWorldBinding.entry.place(live(ch('n')))
    s.pending.resolve(false)
    await flush()
    expect(s.received).toEqual([])
  })

  it('조회 중 레지스트리에서 빠지면(연결 종료) 보내지 않는다', async () => {
    const s = setup()
    const wrapped = withMailNotice(s.wiring)
    wrapped.liveWorldBinding.entry.place(live(ch('n')))
    s.liveRegistry.remove('n')
    s.pending.resolve(true)
    await flush()
    expect(s.received).toEqual([])
  })

  it('조회 중 끊었다 다시 배치되면 새 배치 몫으로 한 번만 보낸다', async () => {
    const s = setup()
    const wrapped = withMailNotice(s.wiring)
    wrapped.liveWorldBinding.entry.place(live(ch('n')))
    s.liveRegistry.remove('n')
    wrapped.liveWorldBinding.entry.place(live(ch('n')))
    s.pending.resolve(true)
    await flush()
    expect(s.received).toEqual([{ id: 'n', event: { type: 'mail:waiting' } }])
  })

  it('조회 중 같은 배치의 라이브가 새 객체로 교체돼도 한 번 보낸다', async () => {
    const s = setup()
    const wrapped = withMailNotice(s.wiring)
    wrapped.liveWorldBinding.entry.place(live(ch('n')))
    s.liveRegistry.register(live(ch('n')))
    s.pending.resolve(true)
    await flush()
    expect(s.received).toEqual([{ id: 'n', event: { type: 'mail:waiting' } }])
  })

  it('조회가 reject되면 characterId를 담아 logger.error 1회만 남기고 보내지 않는다', async () => {
    const s = setup()
    const wrapped = withMailNotice(s.wiring)
    const newcomer = live(ch('n'))

    const placed = wrapped.liveWorldBinding.entry.place(newcomer)
    expect(placed).toBe(newcomer)

    s.pending.reject(new Error('db down'))
    await flush()

    expect(s.received).toEqual([])
    expect(s.logger.error).toHaveBeenCalledTimes(1)
    expect(s.logger.error.mock.calls[0]?.[0]).toMatchObject({ characterId: 'n' })
  })

  it('조회가 동기로 throw해도 place 반환값은 그대로이고 logger.error 1회만 남긴다', async () => {
    const s = setup()
    s.hasLetters.mockImplementation(() => {
      throw new Error('sync boom')
    })
    const wrapped = withMailNotice(s.wiring)
    const newcomer = live(ch('n'))

    expect(wrapped.liveWorldBinding.entry.place(newcomer)).toBe(newcomer)
    await flush()

    expect(s.received).toEqual([])
    expect(s.logger.error).toHaveBeenCalledTimes(1)
    expect(s.logger.error.mock.calls[0]?.[0]).toMatchObject({ characterId: 'n' })
  })

  it('logger.error가 던져도 흐름으로 새지 않는다', async () => {
    const s = setup()
    s.logger.error.mockImplementation(() => {
      throw new Error('log boom')
    })
    const wrapped = withMailNotice(s.wiring)
    wrapped.liveWorldBinding.entry.place(live(ch('n')))
    s.pending.reject(new Error('db down'))
    await flush()
    expect(s.received).toEqual([])
  })
})

describe('withMailNotice — rebind·내부 예외', () => {
  it('이미 레지스트리에 있는 캐릭터의 place(rebind)는 조회하지도 보내지도 않는다', async () => {
    const existing = ch('n')
    const s = setup([existing])
    const wrapped = withMailNotice(s.wiring)

    const placed = wrapped.liveWorldBinding.entry.place(live(ch('n')))
    await flush()

    expect(placed.character).toBe(existing)
    expect(s.hasLetters).not.toHaveBeenCalled()
    expect(s.received).toEqual([])
  })

  it('조회 중 같은 배치에 rebind가 끼어도 원래 배치 몫으로 한 번 보낸다', async () => {
    const s = setup()
    const wrapped = withMailNotice(s.wiring)
    wrapped.liveWorldBinding.entry.place(live(ch('n')))
    wrapped.liveWorldBinding.entry.place(live(ch('n')))
    s.pending.resolve(true)
    await flush()
    expect(s.hasLetters).toHaveBeenCalledTimes(1)
    expect(s.received).toEqual([{ id: 'n', event: { type: 'mail:waiting' } }])
  })

  it('내부 place가 던지면 그대로 전파하고 조회하지 않는다', () => {
    const s = setup()
    s.innerPlace.mockImplementation(() => {
      throw new Error('place boom')
    })
    const wrapped = withMailNotice(s.wiring)
    expect(() => wrapped.liveWorldBinding.entry.place(live(ch('n')))).toThrow('place boom')
    expect(s.hasLetters).not.toHaveBeenCalled()
  })
})

describe('withMailNotice — 참조 보존', () => {
  it('mailStore가 없는 wiring은 같은 참조를 돌려준다', () => {
    const s = setup([], { withStore: false })
    expect(withMailNotice(s.wiring)).toBe(s.wiring)
  })

  it('mailStore가 있으면 place 밖 필드와 lifecyclePort·그 밖의 wiring 필드는 같은 참조다', () => {
    const s = setup()
    const wrapped = withMailNotice(s.wiring)

    expect(wrapped).not.toBe(s.wiring)
    expect(wrapped.liveWorldBinding.entry.place).not.toBe(s.innerPlace)
    expect(wrapped.liveWorldBinding.entry.hydrate).toBe(s.entry.hydrate)
    expect(wrapped.liveWorldBinding.entry.release).toBe(s.entry.release)
    expect(wrapped.liveWorldBinding.resolveRoom).toBe(s.binding.resolveRoom)
    expect(wrapped.liveWorldBinding.now).toBe(s.binding.now)
    expect(wrapped.lifecyclePort).toBe(s.lifecyclePort)
    expect(wrapped.castDeps).toBe(s.castDeps)
    expect(wrapped.getDeps).toBe(s.getDeps)
    expect(wrapped.resolveRoom).toBe(s.wiring.resolveRoom)
    expect(wrapped.mailStore).toBe(s.wiring.mailStore)
  })
})

describe('withEntryWirings — 편지 알림 적용', () => {
  it('새 배치 + 편지 있음이면 입장 공지와 함께 본인에게 mail:waiting 1회가 간다', async () => {
    const s = setup([ch('a')])
    const wrapped = withEntryWirings(s.wiring)

    wrapped.liveWorldBinding.entry.place(live(ch('n', { class: 3 })))
    s.pending.resolve(true)
    await flush()

    expect(s.received.filter((r) => r.event.type === 'chat:notice').map((r) => r.id)).toEqual(['a'])
    expect(waiting(s.received)).toEqual([{ id: 'n', event: { type: 'mail:waiting' } }])
  })

  it('mailStore가 없으면 withEntryWirings는 편지 조회 없이 입장 공지만 보낸다', async () => {
    const s = setup([ch('a')], { withStore: false })
    const wrapped = withEntryWirings(s.wiring)
    wrapped.liveWorldBinding.entry.place(live(ch('n', { class: 3 })))
    await flush()
    expect(s.hasLetters).not.toHaveBeenCalled()
    expect(waiting(s.received)).toEqual([])
  })
})

const MEMO: StoredMemo = {
  _id: 'memo-1',
  senderId: 'a',
  senderName: '이름a',
  sentAt: new Date(1_000),
  text: '안녕',
}

/** 메모 저장소를 더한 묶음 — 메모 조회마다 수동으로 푸는 Promise를 `lists`에 차례로 쌓는다. */
function setupMemoChain(...args: Parameters<typeof setup>) {
  const s = setup(...args)
  const lists: ReturnType<typeof deferred<StoredMemo[]>>[] = []
  const memoStore = fakeMemoStore()
  memoStore.listForRecipient.mockImplementation(() => {
    s.order.push('listMemos')
    const list = deferred<StoredMemo[]>()
    lists.push(list)
    return list.promise
  })
  const wrapped = withMailNotice({ ...s.wiring, memoStore })
  const sentTypes = () => s.received.map((r) => `${r.id}:${r.event.type}`)
  return { ...s, memoStore, lists, wrapped, sentTypes }
}

describe('withMailNotice — 메모 전달 사슬(스펙 §3.4, player.c:243-253)', () => {
  it('memoStore만 있어도 감싸서 메모를 전달하고 편지 알림은 없다', async () => {
    const s = setupMemoChain([], { withStore: false })
    s.wrapped.liveWorldBinding.entry.place(live(ch('n')))
    s.lists[0]?.resolve([MEMO])
    await flush()
    expect(s.sentTypes()).toEqual(['n:memo:delivered'])
    expect(s.memoStore.deleteDelivered.mock.calls).toEqual([['n', ['memo-1']]])
    expect(s.logger.error).not.toHaveBeenCalled()
  })

  it('편지 조회가 먼저 풀려 있어도 메모 전달이 끝난 뒤에 mail:waiting을 보낸다', async () => {
    const s = setupMemoChain()
    s.pending.resolve(true)
    const newcomer = live(ch('n'))
    expect(s.wrapped.liveWorldBinding.entry.place(newcomer)).toBe(newcomer)
    await flush()
    expect(s.order).toEqual(['place', 'listMemos'])

    s.lists[0]?.resolve([MEMO])
    await flush()

    expect(s.sentTypes()).toEqual(['n:memo:delivered', 'n:mail:waiting'])
  })

  it('메모 조회가 reject돼도 mail:waiting 1회를 보낸다', async () => {
    const s = setupMemoChain()
    s.pending.resolve(true)
    s.wrapped.liveWorldBinding.entry.place(live(ch('n')))
    s.lists[0]?.reject(new Error('db down'))
    await flush()
    expect(s.sentTypes()).toEqual(['n:mail:waiting'])
    expect(s.logger.error).toHaveBeenCalledTimes(1)
  })

  it('rebind는 메모를 조회하지 않는다', async () => {
    const s = setupMemoChain([ch('n')])
    s.wrapped.liveWorldBinding.entry.place(live(ch('n')))
    await flush()
    expect(s.memoStore.listForRecipient).not.toHaveBeenCalled()
    expect(s.hasLetters).not.toHaveBeenCalled()
  })

  it('조회 중 레지스트리에서 빠지면 메모를 보내지도 지우지도 않는다', async () => {
    const s = setupMemoChain()
    s.wrapped.liveWorldBinding.entry.place(live(ch('n')))
    s.liveRegistry.remove('n')
    s.lists[0]?.resolve([MEMO])
    await flush()
    expect(s.received).toEqual([])
    expect(s.memoStore.deleteDelivered).not.toHaveBeenCalled()
  })

  it('조회 중 끊었다 다시 배치되면 새 배치 몫으로 한 번만 전달하고 지운다', async () => {
    const s = setupMemoChain()
    s.pending.resolve(true)
    s.wrapped.liveWorldBinding.entry.place(live(ch('n')))
    s.liveRegistry.remove('n')
    s.wrapped.liveWorldBinding.entry.place(live(ch('n')))

    s.lists[0]?.resolve([MEMO])
    await flush()
    expect(s.received).toEqual([])
    expect(s.memoStore.deleteDelivered).not.toHaveBeenCalled()

    s.lists[1]?.resolve([MEMO])
    await flush()
    expect(s.sentTypes()).toEqual(['n:memo:delivered', 'n:mail:waiting'])
    expect(s.memoStore.deleteDelivered).toHaveBeenCalledTimes(1)
  })

  it('조회 중 소켓이 끊기면 라이브 엔트리가 남아 있어도 지우지 않고, 다음 새 배치가 전달한다', async () => {
    const s = setupMemoChain([], { withStore: false })
    // 운영 송신 함수를 그대로 쓴다 — link-dead 유예 동안 바인딩은 남고 소켓만 사라진다.
    let socket: string | undefined = 'socket'
    const safeSend = vi.fn<(socket: string, event: ServerEvent) => boolean>(() => true)
    const sendToCharacter = createSendToCharacter<string>({
      registry: { get: () => ({ connection: {} }) as SessionBinding },
      resolveSocket: () => socket,
      safeSend,
    })
    const castDeps = { ...s.wiring.castDeps, sendToCharacter }
    const wrapped = withMailNotice({ ...s.wiring, castDeps, memoStore: s.memoStore })
    const { entry } = wrapped.liveWorldBinding
    entry.place(live(ch('n')))
    socket = undefined
    s.lists[0]?.resolve([MEMO])
    await flush()
    expect(s.liveRegistry.get('n')).toBeDefined()
    expect(s.memoStore.deleteDelivered).not.toHaveBeenCalled()

    s.liveRegistry.remove('n')
    socket = 'socket'
    entry.place(live(ch('n')))
    s.lists[1]?.resolve([MEMO])
    await flush()
    expect(safeSend.mock.calls.map(([, event]) => event.type)).toEqual(['memo:delivered'])
    expect(s.memoStore.deleteDelivered.mock.calls).toEqual([['n', ['memo-1']]])
  })

  it('소켓이 버린 메모는 남고, 다음 새 배치가 전달하고 지운다', async () => {
    const s = setupMemoChain([], { withStore: false })
    const safeSend = vi.fn<(socket: string, event: ServerEvent) => boolean>(() => true)
    safeSend.mockReturnValueOnce(false)
    const sendToCharacter = createSendToCharacter<string>({
      registry: { get: () => ({ connection: {} }) as SessionBinding },
      resolveSocket: () => 'socket',
      safeSend,
    })
    const castDeps = { ...s.wiring.castDeps, sendToCharacter }
    const wrapped = withMailNotice({ ...s.wiring, castDeps, memoStore: s.memoStore })
    const { entry } = wrapped.liveWorldBinding
    entry.place(live(ch('n')))
    s.lists[0]?.resolve([MEMO])
    await flush()
    expect(safeSend).toHaveBeenCalledTimes(1)
    expect(s.memoStore.deleteDelivered).not.toHaveBeenCalled()

    s.liveRegistry.remove('n')
    entry.place(live(ch('n')))
    s.lists[1]?.resolve([MEMO])
    await flush()
    expect(safeSend).toHaveBeenCalledTimes(2)
    expect(s.memoStore.deleteDelivered.mock.calls).toEqual([['n', ['memo-1']]])
  })

  it('메모 전달을 기다리는 사이 레지스트리에서 빠지면 편지를 조회하지 않는다', async () => {
    const s = setupMemoChain()
    s.wrapped.liveWorldBinding.entry.place(live(ch('n')))
    s.liveRegistry.remove('n')
    s.lists[0]?.resolve([MEMO])
    await flush()
    expect(s.hasLetters).not.toHaveBeenCalled()
  })

  it('메모 전달을 기다리는 사이 나갔다 다시 배치되면 새 배치 몫으로만 편지를 조회한다', async () => {
    const s = setupMemoChain()
    s.wrapped.liveWorldBinding.entry.place(live(ch('n')))
    s.liveRegistry.remove('n')
    s.wrapped.liveWorldBinding.entry.place(live(ch('n')))
    s.lists[0]?.resolve([MEMO])
    await flush()
    expect(s.hasLetters).not.toHaveBeenCalled()

    s.lists[1]?.resolve([MEMO])
    await flush()
    expect(s.hasLetters).toHaveBeenCalledTimes(1)
  })

  it('메모 단계가 실패해도 같은 배치면 편지를 한 번 조회한다', async () => {
    const s = setupMemoChain()
    s.wrapped.liveWorldBinding.entry.place(live(ch('n')))
    s.lists[0]?.reject(new Error('db down'))
    await flush()
    expect(s.hasLetters).toHaveBeenCalledTimes(1)
  })
})
