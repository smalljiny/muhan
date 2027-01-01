import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import type { RoomState } from 'shared'
import { connectMongo, type MongoConnection } from '../db/connection.js'
import { createTcpProxy, type TcpProxy } from '../db/tcpProxy.testutil.js'
import { makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { BankRepository } from '../repo/bankRepository.js'
import { CharacterRepository } from '../repo/characterRepository.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { ObjectRepository } from '../repo/objectRepository.js'
import { WorldRepository } from '../repo/worldRepository.js'
import { FakeClock } from '../util/clock.testutil.js'
import type { SaveLogger } from './logger.js'
import { SaveEngine } from './saveEngine.js'

const DB_NAME = 'muhan_save_outage_test'

/**
 * 프록시를 거치는 연결의 서버 선택 시한(ms). 드라이버가 서버를 다시 확인하는 최소 간격(500ms)보다 길어야
 * 복구 뒤의 첫 시도가 붙는다.
 */
const SERVER_SELECTION_TIMEOUT_MS = 700

/** 큐의 타이머를 줄이는 배수 — 첫 쉬기 1초가 20ms, 종료 시한 30초가 600ms가 된다. */
const TIMER_SPEEDUP = 50

/** 포기한 엔트리마다 남는 로그의 메시지 — 기다림의 로그와 가려 센다. */
const GIVE_UP_MESSAGE = '종료 시한이 지나도록 DB에 닿지 못해 저장을 버린다'

/** 조건이 이루어지기를 기다리는 상한(ms). 부하가 큰 CI를 견디되 시험의 상한(20초)보다 짧다. */
const WAIT = { timeout: 8_000, interval: 10 }

function makeRoomState(roomId: number, direction: string): RoomState {
  return {
    roomId,
    exits: [{ direction, closed: false, locked: false }],
    respawn: [],
    schemaVersion: 1,
  }
}

describe('SaveEngine — 실제 드라이버의 DB 단절 (integration)', () => {
  let harness: MongoTestDb
  let proxy: TcpProxy
  let connection: MongoConnection

  beforeAll(async () => {
    harness = await createMongoTestDb(DB_NAME)
    const mongodPort = harness.client.options.hosts[0]?.port
    if (mongodPort === undefined) throw new Error('mongod의 포트를 알 수 없다')
    proxy = await createTcpProxy(mongodPort)
    connection = await connectMongo(
      `mongodb://127.0.0.1:${proxy.port}/?directConnection=true`,
      DB_NAME,
      { serverSelectionTimeoutMS: SERVER_SELECTION_TIMEOUT_MS },
    )
  }, 60_000)

  afterAll(async () => {
    await connection?.close()
    await proxy?.close()
    await harness?.cleanup()
  })

  function makeEngine(world: WorldRepository, logger: SaveLogger, clock: FakeClock): SaveEngine {
    const { db } = connection
    const objects = new ObjectRepository(db, makeTemplateIndex([]), { warn: vi.fn() })
    return new SaveEngine(
      new CharacterRepository(db, objects),
      new BankRepository(db, objects),
      world,
      objects,
      logger,
      {
        clock,
        queueOptions: {
          // 재시도가 없으면 기다리지 않는 코드는 첫 실패에서 버린다 — 짧은 단절로도 차이가 드러난다.
          maxRetries: 0,
          sleep: () => Promise.resolve(),
          startTimer: (ms, onFire) => {
            const timer = setTimeout(onFire, ms / TIMER_SPEEDUP)
            return () => clearTimeout(timer)
          },
        },
      },
    )
  }

  /** 프록시를 거치지 않는 연결로 저장된 방의 첫 출구 이름을 읽는다. */
  async function savedExit(roomId: number): Promise<string | undefined> {
    const doc = await harness.db.collection<RoomState>('roomStates').findOne({ roomId })
    return doc?.exits[0]?.direction
  }

  it('끊긴 동안 바뀐 방을 다시 이은 뒤 최신 내용으로 저장한다', async () => {
    const logger = { error: vi.fn<SaveLogger['error']>(), info: vi.fn<SaveLogger['info']>() }
    const clock = new FakeClock()
    const world = new WorldRepository(connection.db)
    const upsert = vi.spyOn(world, 'upsert')
    const engine = makeEngine(world, logger, clock)
    engine.start()

    proxy.cut()
    engine.markDirty('roomStates', '1', makeRoomState(1, '북'))
    engine.markDirty('roomStates', '2', makeRoomState(2, '남'))
    clock.tick()
    await vi.waitFor(() => expect(logger.error).toHaveBeenCalled(), WAIT)

    engine.markDirty('roomStates', '1', makeRoomState(1, '동'))
    clock.tick()
    // 세 번째 시도가 시작됐으면 앞의 두 시도가 끊긴 채 실패한 것이다. 기다리지 않는 코드라면 그 둘로
    // 두 방의 첫 내용을 모두 버렸으므로, 여기서 이어야 둘째 방의 유실이 드러난다.
    await vi.waitFor(() => expect(upsert.mock.calls.length).toBeGreaterThanOrEqual(3), WAIT)
    proxy.restore()

    await vi.waitFor(async () => {
      expect([await savedExit(1), await savedExit(2)]).toEqual(['동', '남'])
    }, WAIT)
    await engine.shutdown()
    expect(await savedExit(1)).toBe('동')
    expect(engine.peekPending('roomStates', '1')).toBeUndefined()
    // 끊긴 동안 맺다 만 연결의 오류가 늦게 와 한 번 더 멈출 수 있어 횟수는 보지 않는다(단위 시험이 본다).
    expect(logger.info).toHaveBeenCalled()
  })

  it('끊긴 채 종료하면 시한 뒤 남은 저장을 로그에 남기고 버린 채 끝난다', async () => {
    const logger = { error: vi.fn<SaveLogger['error']>(), info: vi.fn<SaveLogger['info']>() }
    const world = new WorldRepository(connection.db)
    const engine = makeEngine(world, logger, new FakeClock())

    proxy.cut()
    engine.markDirty('roomStates', '3', makeRoomState(3, '서'))
    engine.markDirty('roomStates', '4', makeRoomState(4, '위'))
    await engine.shutdown()

    const givenUp = logger.error.mock.calls.filter(([, message]) => message === GIVE_UP_MESSAGE)
    expect(givenUp.map(([context]) => context)).toEqual([
      { collection: 'roomStates', id: '3' },
      { collection: 'roomStates', id: '4' },
    ])
    expect(engine.peekPending('roomStates', '3')).toBeUndefined()
    expect(engine.peekPending('roomStates', '4')).toBeUndefined()

    // 같은 연결로 다른 방이 저장될 때까지 기다려, 드라이버가 다시 붙은 뒤에도 쓰이지 않았음을 본다.
    proxy.restore()
    await vi.waitFor(() => world.upsert(makeRoomState(5, '아래')), WAIT)
    expect(await savedExit(5)).toBe('아래')
    expect([await savedExit(3), await savedExit(4)]).toEqual([undefined, undefined])
  })
})
