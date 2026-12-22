import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest'
import { resetConfigForTests } from '../config/env.js'
import { makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import type { PlayTimeHandler } from '../world/playTimeBinding.js'
import { makeRoom } from '../world/roomFixtures.testutil.js'
import { DEFAULT_TEST_ORIGIN } from './wsTestClient.testutil.js'
import {
  buildMongoSocketApp,
  closeAndWaitForRelease,
  closeApps,
  connect,
  createMongoRepos,
  enterWorld,
  listen,
  type HarnessAccount,
  type MongoRepos,
  type MongoSocketApp,
} from './mongoSocketHarness.testutil.js'

/**
 * 누적 접속 시간 라이브 월드 통합 테스트(vote-booth-ballot 스펙 §3.11 통합 6번) — 실 소켓·실 Mongo 하네스에
 * 가짜 벽시계를 주입해 접속 중 누적(update.c:49-50)·종료 정산(player.c:325)·저장·재접속 값을 한 번에 태운다.
 */

const ROOM = 1
const ID = 'play-time-live'

const ACCOUNT: HarnessAccount = {
  cookie: `${ID}-cookie`,
  accountId: `${ID}-account`,
  character: { characterId: ID, name: '오래미', class: 4, race: 1, level: 7 },
}

let mongo: MongoTestDb
let repos: MongoRepos

beforeAll(async () => {
  mongo = await createMongoTestDb('muhan_play_time_live_world_test')
  repos = await createMongoRepos(mongo.db, makeTemplateIndex([]), { warn: vi.fn() })
}, 60_000)

afterAll(async () => {
  await mongo.cleanup()
})

describe('누적 접속 시간 — 접속·종료·재접속 (실 소켓 · 실 Mongo)', () => {
  let savedEnv: NodeJS.ProcessEnv
  let apps: MongoSocketApp[]

  beforeEach(async () => {
    await Promise.all(
      ['characters', 'objects'].map((name) => mongo.db.collection(name).deleteMany({})),
    )
    savedEnv = { ...process.env }
    process.env.MONGODB_URI = 'mongodb://localhost:27017'
    process.env.WS_ALLOWED_ORIGINS = DEFAULT_TEST_ORIGIN
    process.env.WS_RECONNECT_GRACE_MS = '1'
    resetConfigForTests()
    apps = []
    await repos.characters.insert(
      makeCharacter({
        _id: ID,
        name: ACCOUNT.character.name,
        accountId: ACCOUNT.accountId,
        currentRoom: ROOM,
      }),
    )
  })

  afterEach(async () => {
    await closeApps(apps)
    process.env = savedEnv
    resetConfigForTests()
    vi.clearAllMocks()
  })

  /** 가짜 벽시계와 포획한 처리기로 앱을 띄운다. */
  async function start(clock: { ms: number }) {
    const bindPlayTime = vi.fn<(handler: PlayTimeHandler) => void>()
    const h = buildMongoSocketApp(
      repos,
      [makeRoom({ roomId: ROOM })],
      [ACCOUNT],
      { warn: vi.fn(), error: vi.fn() },
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      { wallNowMs: () => clock.ms, bindPlayTime },
    )
    apps.push(h)
    const url = await listen(h)
    const handler = bindPlayTime.mock.calls[0]?.[0]
    if (handler === undefined) throw new Error('처리기가 바인딩되지 않았다')
    const enter = async () => {
      const client = connect(url, ACCOUNT.cookie)
      await enterWorld(client, ID)
      return client
    }
    return { h, enter, tick: () => handler(0) }
  }

  it('20초 주기 누적과 종료 정산이 저장되고 재접속이 같은 값을 읽는다', async () => {
    const clock = { ms: 1_765_000_000_000 }
    const first = await start(clock)
    const client = await first.enter()
    const played = (): number | undefined => first.h.liveRegistry.get(ID)?.character.playedSeconds

    first.tick() // 관측 — 기준점만 세운다.
    expect(played()).toBeUndefined()
    clock.ms += 25_000
    first.tick()
    expect(played()).toBe(25)
    clock.ms += 10_000
    first.tick() // 20초 미만이라 더하지 않는다.
    expect(played()).toBe(25)
    clock.ms += 10_000
    await closeAndWaitForRelease(first.h, client, ID, ROOM) // 정산 +20
    await first.h.saveEngine.shutdown()

    expect((await repos.characters.findById(ID))?.playedSeconds).toBe(45)

    const second = await start(clock)
    await second.enter()
    expect(second.h.liveRegistry.get(ID)?.character.playedSeconds).toBe(45)
  })
})
