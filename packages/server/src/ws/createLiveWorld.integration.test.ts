import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { buildApp } from '../app.js'
import { START_ROOM, STARTING_GOLD } from '../auth/characterStartDefaults.js'
import { FirebaseSessionAuthAdapter } from '../auth/firebaseSessionAuthAdapter.js'
import { resetConfigForTests } from '../config/env.js'
import { makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { AccountRepository } from '../repo/accountRepository.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { makeRoom } from '../world/roomFixtures.testutil.js'
import {
  buildMongoSocketApp,
  closeApps,
  connect,
  createMongoRepos,
  listen,
  type MongoRepos,
  type MongoSocketApp,
} from './mongoSocketHarness.testutil.js'
import { DEFAULT_TEST_ORIGIN, enterCreateFlow } from './wsTestClient.testutil.js'

/** 실제 인증 어댑터와 저장소로, 만든 캐릭터가 저장되고 그대로 게임에 들어가는지 본다. */

const COOKIE = 'create-entry-cookie'
const ACCOUNT = 'create-entry-account'
const READER_MS = 5_000

let mongo: MongoTestDb
let repos: MongoRepos
let app: MongoSocketApp

beforeAll(async () => {
  mongo = await createMongoTestDb('muhan_create_live_world_test')
  repos = await createMongoRepos(mongo.db, makeTemplateIndex([]), { warn: vi.fn() })
}, 60_000)

afterAll(() => mongo.cleanup())

beforeEach(() => {
  vi.stubEnv('MONGODB_URI', 'mongodb://localhost:27017')
  vi.stubEnv('WS_ALLOWED_ORIGINS', DEFAULT_TEST_ORIGIN)
  vi.stubEnv('WS_RECONNECT_GRACE_MS', '1')
  resetConfigForTests()
  const logger = { warn: vi.fn(), error: vi.fn() }
  const base = buildMongoSocketApp(repos, [makeRoom({ roomId: START_ROOM, name: '시작 방' })], [], logger)
  const sessionAuth = new FirebaseSessionAuthAdapter(
    (cookie) => Promise.resolve(cookie === COOKIE ? { uid: ACCOUNT } : null),
    new AccountRepository(mongo.db),
    repos.characters,
  )
  const { bundle: liveWorldDeps, bankWiringInputs } = base
  app = { ...base, app: buildApp({ sessionAuth, liveWorldDeps, bankWiringInputs }) }
})

afterEach(async () => {
  await closeApps([app])
  vi.unstubAllEnvs()
  resetConfigForTests()
})

it('만든 캐릭터가 고른 값대로 저장되고 시작 방에 들어간다', async () => {
  const ws = connect(await listen(app), COOKIE)

  const reader = await enterCreateFlow(
    ws,
    {
      name: '한별',
      gender: 2,
      class: 4,
      stats: [12, 10, 12, 10, 10],
      weapon: 2,
      alignment: 2,
      race: 5,
    },
    READER_MS,
  )

  expect(await reader.next(READER_MS)).toMatchObject({ type: 'world:room', roomId: START_ROOM })
  const [saved] = await mongo.db.collection('characters').find({ accountId: ACCOUNT }).toArray()
  expect(saved).toMatchObject({
    name: '한별',
    gender: 2,
    class: 4,
    // 인간족은 맷집이 1 오른다.
    stats: [12, 10, 13, 10, 10],
    weapon: 2,
    chaos: true,
    race: 5,
    level: 1,
    gold: STARTING_GOLD,
    currentRoom: START_ROOM,
  })
  ws.close()
})
