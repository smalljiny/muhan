import { inspect } from 'node:util'
import type { FastifyBaseLogger } from 'fastify'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { WebSocket } from 'ws'
import { serverEventSchema } from 'shared'
import { resetConfigForTests } from '../config/env.js'
import type { StoredMemo } from '../memo/memoStore.js'
import { fakeMemoStore } from './handlers/memo.testutil.js'
import { deliverMemos, type MemoDeliveryDeps } from './memoNoticeWiring.js'
import { createSafeSend } from './safeSend.js'
import { createSendToCharacter } from './roomChannelPortAssembly.js'
import type { SessionBinding } from './sessionRegistry.js'

/**
 * 접속 메모 전달(offline-memo-notes 스펙 §3.4, 원본 `init_ply` `player.c:243-248`) — 남긴 순으로 한 번에
 * 보낸 뒤 보낸 `_id`만 지운다. 어떤 실패도 반환 Promise 밖으로 나가지 않는다.
 */

const RECIPIENT = 'n'
const SECRET = '비밀 본문'

const memo = (n: number): StoredMemo => ({
  _id: `memo-${n}`,
  senderId: `sender-${n}`,
  senderName: `보낸이${n}`,
  sentAt: new Date(1_000 * n),
  text: `${SECRET} ${n}`,
})

/** 호출 순서를 기록하는 의존 묶음. 배치는 기본으로 살아 있다. */
function setup(memos: readonly StoredMemo[] = [memo(1), memo(2), memo(3)]) {
  const order: string[] = []
  const store = fakeMemoStore()
  store.listForRecipient.mockImplementation(() => {
    order.push('list')
    return Promise.resolve([...memos])
  })
  store.deleteDelivered.mockImplementation(() => {
    order.push('delete')
    return Promise.resolve()
  })
  const sendToCharacter = vi.fn<MemoDeliveryDeps['sendToCharacter']>(() => {
    order.push('send')
    return true
  })
  const logger = { error: vi.fn() }
  const isCurrentBatch = vi.fn(() => {
    order.push('batch')
    return true
  })
  const run = () => deliverMemos({ store, sendToCharacter, logger }, RECIPIENT, isCurrentBatch)
  return { order, store, sendToCharacter, logger, isCurrentBatch, run }
}

/** 로그가 1건이고 필드가 `err`·`characterId`뿐이며 메모 본문이 섞이지 않았는지 본다. */
function expectOneCleanLog(error: ReturnType<typeof setup>['logger']['error'], err: Error) {
  expect(error).toHaveBeenCalledTimes(1)
  expect(error.mock.calls[0]?.[0]).toEqual({ err, characterId: RECIPIENT })
  expect(inspect(error.mock.calls, { depth: null })).not.toContain(SECRET)
}

describe('deliverMemos — 전달', () => {
  it('조회 → 배치 확인 → 남긴 순 memo:delivered 1건 → 보낸 _id 삭제 1회 순서로 돈다', async () => {
    const s = setup()

    await s.run()

    expect(s.order).toEqual(['list', 'batch', 'send', 'delete'])
    expect(s.store.listForRecipient).toHaveBeenCalledWith(RECIPIENT)
    expect(s.sendToCharacter.mock.calls).toEqual([
      [
        RECIPIENT,
        {
          type: 'memo:delivered',
          memos: [1, 2, 3].map((n) => ({
            sender: `보낸이${n}`,
            sentAt: 1_000 * n,
            text: `${SECRET} ${n}`,
          })),
        },
      ],
    ])
    expect(serverEventSchema.safeParse(s.sendToCharacter.mock.calls[0]?.[1]).success).toBe(true)
    expect(s.store.deleteDelivered.mock.calls).toEqual([
      [RECIPIENT, ['memo-1', 'memo-2', 'memo-3']],
    ])
    expect(s.logger.error).not.toHaveBeenCalled()
  })

  it('메모가 0건이면 보내지도 지우지도 않는다', async () => {
    const s = setup([])
    await s.run()
    expect(s.order).toEqual(['list'])
    expect(s.logger.error).not.toHaveBeenCalled()
  })

  it('조회가 풀린 때 같은 배치가 아니면 보내지도 지우지도 않는다', async () => {
    const s = setup()
    s.isCurrentBatch.mockReturnValue(false)
    await s.run()
    expect(s.isCurrentBatch).toHaveBeenCalledTimes(1)
    expect(s.order).toEqual(['list'])
    expect(s.logger.error).not.toHaveBeenCalled()
  })
})

describe('deliverMemos — 보내지 못한 메모', () => {
  it.each([
    { name: 'false(소켓 없음)', sent: false },
    { name: '값 없음(전송 없는 조립)', sent: undefined },
  ])('송신 함수가 $name을 돌려주면 지우지 않고 오류로 기록하지도 않는다', async ({ sent }) => {
    const s = setup()
    s.sendToCharacter.mockReturnValue(sent)
    await s.run()
    expect(s.sendToCharacter).toHaveBeenCalledTimes(1)
    expect(s.store.deleteDelivered).not.toHaveBeenCalled()
    expect(s.logger.error).not.toHaveBeenCalled()
  })

  it.each([
    { name: '바인딩이 없으면 false', bound: false, socket: 'socket', sent: false },
    { name: '소켓이 없으면 false', bound: true, socket: undefined, sent: false },
    { name: '소켓에 넘겼으면 true', bound: true, socket: 'socket', sent: true },
  ])('createSendToCharacter — $name', ({ bound, socket, sent }) => {
    const safeSend = vi.fn(() => true)
    const send = createSendToCharacter<string>({
      registry: { get: () => (bound ? ({ connection: {} } as SessionBinding) : undefined) },
      resolveSocket: () => socket,
      safeSend,
    })
    expect(send(RECIPIENT, { type: 'memo:written' })).toBe(sent)
    expect(safeSend).toHaveBeenCalledTimes(sent ? 1 : 0)
  })

  it('createSendToCharacter — 소켓이 있어도 safeSend가 버렸으면 false', () => {
    const safeSend = vi.fn(() => false)
    const send = createSendToCharacter<string>({
      registry: { get: () => ({ connection: {} }) as SessionBinding },
      resolveSocket: () => 'socket',
      safeSend,
    })
    expect(send(RECIPIENT, { type: 'memo:written' })).toBe(false)
    expect(safeSend).toHaveBeenCalledTimes(1)
  })
})

describe('deliverMemos — 실제 송신 함수와 가짜 소켓', () => {
  // createSafeSend가 getConfig()로 전체 env를 읽으므로 기본값 없는 필드를 채운다(safeSend.test.ts와 같다).
  beforeEach(() => {
    vi.stubEnv('MONGODB_URI', 'mongodb://localhost:27017')
    vi.stubEnv('WS_ALLOWED_ORIGINS', 'http://localhost')
    vi.stubEnv('WS_MAX_BUFFERED_BYTES', '1000')
    resetConfigForTests()
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    resetConfigForTests()
  })

  it.each([
    { name: '열린 소켓이면 보내고 지운다', readyState: 1, bufferedAmount: 0, sends: 1 },
    { name: '닫히는 중이면 지우지 않는다', readyState: 2, bufferedAmount: 0, sends: 0 },
    { name: '버퍼가 찼으면 지우지 않는다', readyState: 1, bufferedAmount: 1001, sends: 0 },
  ])('$name', async ({ readyState, bufferedAmount, sends }) => {
    const { store, logger, isCurrentBatch } = setup([memo(1)])
    const socket = { readyState, OPEN: 1, bufferedAmount, send: vi.fn(), close: vi.fn() }
    const sendToCharacter = createSendToCharacter<WebSocket>({
      registry: { get: () => ({ connection: {} }) as SessionBinding },
      resolveSocket: () => socket as unknown as WebSocket,
      safeSend: createSafeSend(logger as unknown as FastifyBaseLogger),
    })

    await deliverMemos({ store, sendToCharacter, logger }, RECIPIENT, isCurrentBatch)

    expect(socket.send).toHaveBeenCalledTimes(sends)
    expect(store.deleteDelivered).toHaveBeenCalledTimes(sends)
    expect(logger.error).not.toHaveBeenCalled()
  })
})

describe('deliverMemos — 실패 격리', () => {
  it('송신이 던지면 지우지 않고 기록만 한다', async () => {
    const s = setup()
    const err = new Error('send boom')
    s.sendToCharacter.mockImplementation(() => {
      throw err
    })
    await expect(s.run()).resolves.toBeUndefined()
    expect(s.store.deleteDelivered).not.toHaveBeenCalled()
    expectOneCleanLog(s.logger.error, err)
  })

  it('조회가 reject되면 기록만 하고 보내지 않는다', async () => {
    const s = setup()
    const err = new Error('db down')
    s.store.listForRecipient.mockRejectedValue(err)
    await expect(s.run()).resolves.toBeUndefined()
    expect(s.order).toEqual([])
    expectOneCleanLog(s.logger.error, err)
  })

  it('조회가 동기로 던져도 reject가 아니라 기록으로 끝난다', async () => {
    const s = setup()
    const err = new Error('sync boom')
    s.store.listForRecipient.mockImplementation(() => {
      throw err
    })
    await expect(s.run()).resolves.toBeUndefined()
    expect(s.order).toEqual([])
    expectOneCleanLog(s.logger.error, err)
  })

  it('삭제가 reject돼도 기록만 하고 이미 보낸 이벤트는 1건이다', async () => {
    const s = setup()
    const err = new Error('delete down')
    s.store.deleteDelivered.mockRejectedValue(err)
    await expect(s.run()).resolves.toBeUndefined()
    expect(s.sendToCharacter).toHaveBeenCalledTimes(1)
    expectOneCleanLog(s.logger.error, err)
  })

  it('logger.error가 던져도 resolve된다', async () => {
    const s = setup()
    s.store.listForRecipient.mockRejectedValue(new Error('db down'))
    s.logger.error.mockImplementation(() => {
      throw new Error('log boom')
    })
    await expect(s.run()).resolves.toBeUndefined()
    expect(s.logger.error).toHaveBeenCalledTimes(1)
  })
})
