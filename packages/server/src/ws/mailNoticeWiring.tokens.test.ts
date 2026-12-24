import { describe, expect, it, vi } from 'vitest'
import type { ServerEvent } from 'shared'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import type { LiveCharacter } from '../world/liveCharacterRegistry.js'
import type { MailStore } from '../mail/mailStore.js'
import type { StoredMemo } from '../memo/memoStore.js'
import { settle } from './handlers/mail.testutil.js'
import { fakeMemoStore } from './handlers/memo.testutil.js'
import type { LiveWorldWiring } from './liveWorldWiring.js'
import { withMailNotice } from './mailNoticeWiring.js'
import { createPlacementTokens } from './placementTokens.js'

/**
 * 접속 편지 알림이 끝난 뒤 접속 표시가 남지 않는지 본다. 무엇을 언제 보내는지는 `mailNoticeWiring.test.ts`가 본다.
 */

/** 수동으로 푸는 Promise — 조회가 풀리는 시점과 순서를 테스트가 정한다. */
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

type Deferred<T> = ReturnType<typeof deferred<T>>

/** 부를 때마다 새 deferred를 `calls`에 쌓고 그 Promise를 돌려주는 함수를 만든다. */
function deferredCalls<T>() {
  const calls: Deferred<T>[] = []
  const next = (): Promise<T> => {
    const call = deferred<T>()
    calls.push(call)
    return call.promise
  }
  /** `index`번째 호출. 아직 부르지 않았으면 테스트를 실패시킨다. */
  const at = (index: number): Deferred<T> => {
    const call = calls[index]
    if (call === undefined) throw new Error(`${index}번째 호출이 없다`)
    return call
  }
  return { next, at }
}

const MEMO: StoredMemo = {
  _id: 'memo-1',
  senderId: 'a',
  senderName: '이름a',
  sentAt: new Date(1_000),
  text: '안녕',
}

type Stores = 'mail' | 'memo' | 'both'

/** 진짜 레지스트리와 진짜 토큰 표 위의 묶음. 조회와 삭제는 모두 호출마다 따로 푼다. */
function setup(stores: Stores) {
  const liveRegistry = createLiveCharacterRegistry()
  const sent: ServerEvent['type'][] = []
  const sendToCharacter = vi.fn((_id: string, event: ServerEvent) => {
    sent.push(event.type)
    return true
  })
  const logger = { error: vi.fn(), warn: vi.fn() }
  const innerPlace = vi.fn((l: LiveCharacter) => {
    const existing = liveRegistry.get(l.character._id)
    if (existing !== undefined) return existing
    liveRegistry.register(l)
    return l
  })

  const letters = deferredCalls<boolean>()
  const lists = deferredCalls<StoredMemo[]>()
  const deletes = deferredCalls<void>()
  const hasLetters = vi.fn<MailStore['hasLetters']>(letters.next)
  const memoStore = fakeMemoStore()
  memoStore.listForRecipient.mockImplementation(lists.next)
  memoStore.deleteDelivered.mockImplementation(deletes.next)

  const wiring = {
    liveWorldBinding: { entry: { hydrate: vi.fn(), place: innerPlace, release: vi.fn() } },
    castDeps: { liveRegistry, sendToCharacter, logger },
    ...(stores === 'memo' ? {} : { mailStore: { hasLetters } }),
    ...(stores === 'mail' ? {} : { memoStore }),
  } as unknown as LiveWorldWiring

  const placements = createPlacementTokens()
  const begin = vi.spyOn(placements, 'begin')
  const { entry } = withMailNotice(wiring, placements).liveWorldBinding
  const enter = (): void => {
    entry.place({ character: makeCharacter({ _id: 'n', name: '이름n' }), inventory: [] })
  }
  const leave = (): void => {
    liveRegistry.remove('n')
  }
  const count = (type: ServerEvent['type']) => sent.filter((t) => t === type).length
  return {
    placements,
    begin,
    enter,
    leave,
    letters,
    lists,
    deletes,
    hasLetters,
    memoStore,
    innerPlace,
    sendToCharacter,
    logger,
    sent,
    count,
  }
}

describe('withMailNotice — 편지 조회가 끝나면 항목을 지운다', () => {
  it.each([
    { name: '편지 있음', has: true, sent: ['mail:waiting'] },
    { name: '편지 없음', has: false, sent: [] },
  ])('$name', async ({ has, sent }) => {
    const s = setup('mail')
    s.enter()
    await settle()
    expect(s.placements.size()).toBe(1)

    s.letters.at(0).resolve(has)
    await settle()

    expect(s.sent).toEqual(sent)
    expect(s.placements.size()).toBe(0)
  })

  it('조회가 거부됨', async () => {
    const s = setup('mail')
    s.enter()
    expect(s.placements.size()).toBe(1)
    s.letters.at(0).reject(new Error('db down'))
    await settle()
    expect(s.logger.error).toHaveBeenCalledTimes(1)
    expect(s.placements.size()).toBe(0)
  })

  it('조회가 동기로 던짐', async () => {
    const s = setup('mail')
    s.hasLetters.mockImplementation(() => {
      throw new Error('sync boom')
    })
    s.enter()
    await settle()
    expect(s.begin).toHaveBeenCalledTimes(1)
    expect(s.logger.error).toHaveBeenCalledTimes(1)
    expect(s.placements.size()).toBe(0)
  })

  it('편지 알림 보내기가 던짐', async () => {
    const s = setup('mail')
    s.sendToCharacter.mockImplementation(() => {
      throw new Error('send boom')
    })
    s.enter()
    s.letters.at(0).resolve(true)
    await settle()
    expect(s.begin).toHaveBeenCalledTimes(1)
    expect(s.sendToCharacter).toHaveBeenCalledTimes(1)
    expect(s.logger.error).toHaveBeenCalledTimes(1)
    expect(s.placements.size()).toBe(0)
  })

  it('조회가 거부되고 오류 기록도 던짐', async () => {
    const s = setup('mail')
    s.logger.error.mockImplementation(() => {
      throw new Error('log boom')
    })
    s.enter()
    s.letters.at(0).reject(new Error('db down'))
    await settle()
    expect(s.begin).toHaveBeenCalledTimes(1)
    expect(s.placements.size()).toBe(0)
  })

  it('조회 중 나감', async () => {
    const s = setup('mail')
    s.enter()
    s.leave()
    s.letters.at(0).resolve(true)
    await settle()
    expect(s.begin).toHaveBeenCalledTimes(1)
    expect(s.sent).toEqual([])
    expect(s.placements.size()).toBe(0)
  })
})

describe('withMailNotice — 메모 전달까지 끝나야 항목을 지운다', () => {
  it('메모만 있으면 지우는 요청이 끝난 뒤에 항목이 없어진다', async () => {
    const s = setup('memo')
    s.enter()
    s.lists.at(0).resolve([MEMO])
    await settle()
    expect(s.sent).toEqual(['memo:delivered'])
    expect(s.memoStore.deleteDelivered).toHaveBeenCalledTimes(1)
    expect(s.placements.size()).toBe(1)

    s.deletes.at(0).resolve()
    await settle()
    expect(s.placements.size()).toBe(0)
  })

  it('메모를 지우는 요청이 거부돼도 항목이 없어진다', async () => {
    const s = setup('memo')
    s.enter()
    s.lists.at(0).resolve([MEMO])
    await settle()
    expect(s.placements.size()).toBe(1)
    s.deletes.at(0).reject(new Error('db down'))
    await settle()
    expect(s.logger.error).toHaveBeenCalledTimes(1)
    expect(s.placements.size()).toBe(0)
  })

  it('메모만 있고 메모 조회가 거부돼도 항목이 없어진다', async () => {
    const s = setup('memo')
    s.enter()
    expect(s.placements.size()).toBe(1)
    s.lists.at(0).reject(new Error('db down'))
    await settle()
    expect(s.logger.error).toHaveBeenCalledTimes(1)
    expect(s.placements.size()).toBe(0)
  })

  it('둘 다 있으면 메모와 편지가 모두 끝난 뒤에 항목이 없어진다', async () => {
    const s = setup('both')
    s.enter()
    s.lists.at(0).resolve([MEMO])
    await settle()
    s.deletes.at(0).resolve()
    await settle()
    expect(s.hasLetters).toHaveBeenCalledTimes(1)
    expect(s.placements.size()).toBe(1)

    s.letters.at(0).resolve(true)
    await settle()
    expect(s.sent).toEqual(['memo:delivered', 'mail:waiting'])
    expect(s.placements.size()).toBe(0)
  })

  it('둘 다 있고 메모 조회가 거부되면 편지 조회가 끝난 뒤에 항목이 없어진다', async () => {
    const s = setup('both')
    s.enter()
    s.lists.at(0).reject(new Error('db down'))
    await settle()
    expect(s.placements.size()).toBe(1)
    s.letters.at(0).resolve(true)
    await settle()
    expect(s.sent).toEqual(['mail:waiting'])
    expect(s.placements.size()).toBe(0)
  })

  it('메모를 기다리는 사이 나가면 편지를 조회하지 않고 항목이 없어진다', async () => {
    const s = setup('both')
    s.enter()
    s.leave()
    expect(s.placements.size()).toBe(1)
    s.lists.at(0).resolve([MEMO])
    await settle()
    expect(s.sent).toEqual([])
    expect(s.hasLetters).not.toHaveBeenCalled()
    expect(s.placements.size()).toBe(0)
  })
})

describe('withMailNotice — 조회 중 나갔다 다시 들어옴', () => {
  /** 편지 조회가 둘 다 풀리지 않은 채로 나갔다 다시 들어온 상태. */
  function reentered() {
    const s = setup('mail')
    s.enter()
    s.leave()
    s.enter()
    expect(s.hasLetters).toHaveBeenCalledTimes(2)
    expect(s.placements.size()).toBe(1)
    return s
  }

  it('앞 조회가 먼저 끝나면 새 접속의 항목이 남고, 새 조회가 끝나야 알림 한 번과 함께 없어진다', async () => {
    const s = reentered()
    s.letters.at(0).resolve(true)
    await settle()
    expect(s.count('mail:waiting')).toBe(0)
    expect(s.placements.size()).toBe(1)

    s.letters.at(1).resolve(true)
    await settle()
    expect(s.count('mail:waiting')).toBe(1)
    expect(s.placements.size()).toBe(0)
  })

  it('새 조회가 먼저 끝나 항목이 없어진 뒤 앞 조회가 true로 풀려도 다시 알리지 않는다', async () => {
    const s = reentered()
    s.letters.at(1).resolve(true)
    await settle()
    expect(s.count('mail:waiting')).toBe(1)
    expect(s.placements.size()).toBe(0)

    s.letters.at(0).resolve(true)
    await settle()
    expect(s.count('mail:waiting')).toBe(1)
    expect(s.placements.size()).toBe(0)
  })

  it('항목이 없어진 뒤 다시 들어와도 오래 걸린 앞 조회는 그 접속의 몫으로 알리지 않는다', async () => {
    const s = reentered()
    s.letters.at(1).resolve(true)
    await settle()
    s.leave()
    s.enter()
    expect(s.placements.size()).toBe(1)

    s.letters.at(0).resolve(true)
    await settle()
    expect(s.count('mail:waiting')).toBe(1)
    expect(s.placements.size()).toBe(1)

    s.letters.at(2).resolve(true)
    await settle()
    expect(s.count('mail:waiting')).toBe(2)
    expect(s.placements.size()).toBe(0)
  })

  it('앞 접속이 끝나 항목이 없어진 뒤의 새 접속도 제 몫으로 한 번 알린다', async () => {
    const s = setup('mail')
    s.enter()
    s.letters.at(0).resolve(true)
    await settle()
    s.leave()
    s.enter()
    s.letters.at(1).resolve(true)
    await settle()
    expect(s.count('mail:waiting')).toBe(2)
    expect(s.placements.size()).toBe(0)
  })

  /** 메모 조회 중 나갔다 다시 들어온 상태. 새 접속만 지우는 요청과 편지 조회로 이어진다. */
  function reenteredWithMemo() {
    const s = setup('both')
    s.enter()
    s.leave()
    s.enter()
    const finishOld = async () => {
      s.lists.at(0).resolve([MEMO])
      await settle()
    }
    const finishNew = async () => {
      s.lists.at(1).resolve([MEMO])
      await settle()
      s.deletes.at(0).resolve()
      await settle()
      s.letters.at(0).resolve(true)
      await settle()
    }
    return { ...s, finishOld, finishNew }
  }

  it.each([
    { name: '앞 메모 조회가 먼저', order: ['finishOld', 'finishNew'], left: 1 },
    { name: '새 메모 조회가 먼저', order: ['finishNew', 'finishOld'], left: 0 },
  ] as const)('$name 끝나도 알림은 한 번씩이고 항목이 없어진다', async ({ order, left }) => {
    const s = reenteredWithMemo()
    await s[order[0]]()
    expect(s.placements.size()).toBe(left)
    await s[order[1]]()
    expect(s.sent).toEqual(['memo:delivered', 'mail:waiting'])
    expect(s.memoStore.deleteDelivered).toHaveBeenCalledTimes(1)
    expect(s.placements.size()).toBe(0)
  })
})

describe('withMailNotice — 항목을 만들지 않는 배치', () => {
  it('내부 place가 던지면 항목이 생기지 않는다', () => {
    const s = setup('both')
    s.innerPlace.mockImplementation(() => {
      throw new Error('place boom')
    })
    expect(s.enter).toThrow('place boom')
    expect(s.begin).not.toHaveBeenCalled()
    expect(s.placements.size()).toBe(0)
  })

  it('조회 중의 rebind는 토큰을 새로 만들지 않는다', async () => {
    const s = setup('mail')
    s.enter()
    s.enter()
    expect(s.begin).toHaveBeenCalledTimes(1)
    s.letters.at(0).resolve(true)
    await settle()
    expect(s.count('mail:waiting')).toBe(1)
    expect(s.placements.size()).toBe(0)
  })
})
