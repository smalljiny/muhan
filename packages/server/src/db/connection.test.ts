import { vi, describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest'
import { MongoClient } from 'mongodb'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { connectMongo, type MongoConnection } from './connection.js'
import { pingDb } from './health.js'

describe('connectMongo (integration)', () => {
  let mongod: MongoMemoryServer

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create()
  }, 60_000)

  afterAll(async () => {
    await mongod.stop()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('유효한 URI에 연결하면 사용 가능한 Db를 반환하고 연결 상태를 감시한다', async () => {
    let conn: MongoConnection | undefined
    try {
      conn = await connectMongo(mongod.getUri(), 'muhan_conn_test')
      await expect(pingDb(conn.db)).resolves.toBe(true)
      // connect 이전에 리스너를 붙였으므로 초기 handshake heartbeat로 플래그가 true다.
      expect(conn.isConnected()).toBe(true)
    } finally {
      await conn?.close()
    }
  })

  it('잘못된 URI는 빠르게 reject한다(fail-fast)', async () => {
    // serverSelectionTimeoutMS를 짧게 줘 30s 기본값으로 인한 hang을 피한다.
    await expect(
      connectMongo('mongodb://127.0.0.1:1/nope', 'db', { serverSelectionTimeoutMS: 500 }),
    ).rejects.toThrow()
  })

  // 드라이버는 `.`이 든 DB 이름을 client.db()에서 거부한다.
  it.each([{ closeFails: false }, { closeFails: true }])(
    '연결한 뒤 DB 이름이 틀리면 닫고 원래 오류를 던진다(닫기 거부: $closeFails)',
    async ({ closeFails }) => {
      const name = 'a.b'
      const originalClose = MongoClient.prototype.close
      const connectSpy = vi.spyOn(MongoClient.prototype, 'connect')
      const dbSpy = vi.spyOn(MongoClient.prototype, 'db')
      const closeSpy = vi.spyOn(MongoClient.prototype, 'close').mockImplementation(async function (
        this: MongoClient,
      ) {
        await originalClose.call(this)
        if (closeFails) throw new Error('닫기 실패')
      })

      try {
        const error: unknown = await connectMongo(mongod.getUri(), name).catch((e: unknown) => e)

        // 연결은 성공했고 client.db()가 던졌다. 그 오류 객체가 그대로 나온다.
        await expect(connectSpy.mock.results[0]?.value).resolves.toBeInstanceOf(MongoClient)
        expect(dbSpy).toHaveBeenCalledWith(name)
        expect(dbSpy.mock.results[0]?.type).toBe('throw')
        expect(error).toBeInstanceOf(Error)
        expect(error).toBe(dbSpy.mock.results[0]?.value)
        expect(closeSpy).toHaveBeenCalledTimes(1)
        expect(closeSpy.mock.contexts[0]).toBe(connectSpy.mock.contexts[0])
      } finally {
        // 단언이 실패해도 mongod를 멈출 수 있게 남은 클라이언트를 정리한다.
        for (const client of connectSpy.mock.contexts) await originalClose.call(client)
      }
    },
  )
})
