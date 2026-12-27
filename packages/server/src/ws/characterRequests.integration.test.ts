import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { PROTOCOL_VERSION, type ClientCommand } from 'shared'
import type { WebSocket } from 'ws'
import { buildApp } from '../app.js'
import { START_ROOM, STARTING_GOLD } from '../auth/characterStartDefaults.js'
import { FirebaseSessionAuthAdapter } from '../auth/firebaseSessionAuthAdapter.js'
import { resetConfigForTests } from '../config/env.js'
import { makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { AccountRepository } from '../repo/accountRepository.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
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
import { createMessageReader, DEFAULT_TEST_ORIGIN, waitForOpen } from './wsTestClient.testutil.js'

/** 실제 인증 어댑터와 저장소로, 한 번에 만들고 지우는 명령을 소켓으로 잇는다. */

const COOKIE = 'character-requests-cookie'
const ACCOUNT = 'character-requests-account'
const READER_MS = 5_000

const CREATE = {
  type: 'session:createCharacter',
  name: 'Hanbyul',
  gender: 2,
  class: 4,
  race: 5,
  stats: [12, 10, 12, 10, 10],
  weapon: 2,
  alignment: 2,
  id: 'c1',
} satisfies ClientCommand

const remove = (characterId: string, confirm = '찐짜로') =>
  ({ type: 'session:deleteCharacter', characterId, confirm, id: 'd1' }) satisfies ClientCommand

let mongo: MongoTestDb
let repos: MongoRepos
let app: MongoSocketApp
let ws: WebSocket

beforeAll(async () => {
  mongo = await createMongoTestDb('muhan_character_requests_test')
  repos = await createMongoRepos(mongo.db, makeTemplateIndex([]), { warn: vi.fn() })
}, 60_000)

afterAll(() => mongo.cleanup())

beforeEach(async () => {
  for (const name of ['accounts', 'characters']) await mongo.db.collection(name).deleteMany({})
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
  const { bundle: liveWorldDeps } = base
  app = { ...base, app: buildApp({ sessionAuth, liveWorldDeps }) }
})

afterEach(async () => {
  ws.close()
  await closeApps([app])
  vi.unstubAllEnvs()
  resetConfigForTests()
})

const seed = (id: string, accountId: string, name: string): Promise<unknown> =>
  repos.characters.insert(makeCharacter({ _id: id, accountId, name, currentRoom: START_ROOM }))

const listOf = (...characterIds: readonly string[]) => ({
  type: 'session:characterList',
  characters: characterIds.map((characterId) => ({ characterId })),
})

/** 선택 화면까지 간다. `ask`는 명령을 보내고 이어지는 프레임들이 차례로 그 모양인지 본다. */
async function openSelect(...owned: readonly string[]) {
  ws = connect(await listen(app), COOKIE)
  const reader = createMessageReader(ws)
  await waitForOpen(ws)
  const expectFrames = async (...frames: readonly object[]): Promise<void> => {
    for (const frame of frames) expect(await reader.next(READER_MS)).toMatchObject(frame)
  }
  const ask = (command: ClientCommand, ...frames: readonly object[]): Promise<void> => {
    ws.send(JSON.stringify(command))
    return expectFrames(...frames)
  }
  await expectFrames({ type: 'system:hello' })
  await ask(
    { type: 'system:ready', protocolVersion: PROTOCOL_VERSION },
    listOf(...owned),
  )
  return ask
}

const savedOf = (accountId: string) =>
  mongo.db.collection('characters').find({ accountId }).toArray()

it('만든 캐릭터가 고른 값대로 저장되고 시작 방에 들어간다', async () => {
  const ask = await openSelect()

  await ask(CREATE, { type: 'session:entered' }, { type: 'world:room', roomId: START_ROOM })

  expect(await savedOf(ACCOUNT)).toMatchObject([
    {
      name: 'Hanbyul',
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
    },
  ])
})

it('이미 있는 이름이면 만들지 않고, 같은 연결에서 이름만 바꾸면 만든다', async () => {
  await seed('other-1', 'other-account', 'hanbyul')
  const ask = await openSelect()

  await ask(CREATE, { type: 'session:nameRejected', reason: 'taken', correlationId: 'c1' })
  expect(await savedOf(ACCOUNT)).toEqual([])

  await ask({ ...CREATE, name: '한별' }, { type: 'session:entered' })
  expect(await savedOf(ACCOUNT)).toMatchObject([{ name: '한별' }])
})

it('다섯이 있으면 만들지 않고, 하나를 지우면 만든다', async () => {
  const owned = ['mine-1', 'mine-2', 'mine-3', 'mine-4', 'mine-5']
  for (const id of owned) await seed(id, ACCOUNT, id)
  const ask = await openSelect(...owned)

  await ask(
    CREATE,
    { type: 'error', code: 'rule_rejected', correlationId: 'c1' },
    listOf(...owned),
  )
  expect(await savedOf(ACCOUNT)).toHaveLength(5)

  await ask(remove('mine-1'), listOf(...owned.slice(1)))
  await ask(CREATE, { type: 'session:entered' })
})

it('글이 맞고 내 캐릭터일 때만 지우고 새 목록을 보낸다', async () => {
  await seed('mine-1', ACCOUNT, '내것')
  await seed('other-1', 'other-account', '남의것')
  const ask = await openSelect('mine-1')

  await ask(remove('mine-1', '찐짜로 '), {
    type: 'error',
    code: 'rule_rejected',
    correlationId: 'd1',
  })
  await ask(
    remove('other-1'),
    { type: 'error', code: 'unauthorized', correlationId: 'd1' },
    listOf('mine-1'),
  )
  expect(await repos.characters.findById('mine-1')).toMatchObject({ status: 'active' })
  expect(await repos.characters.findById('other-1')).toMatchObject({ status: 'active' })

  await ask(remove('mine-1'), listOf())
  expect(await repos.characters.findById('mine-1')).toMatchObject({ status: 'deleted' })
})
