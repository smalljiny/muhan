import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest'
import type { Character, ClientCommand, ObjectInstance } from 'shared'
import type { WebSocket } from 'ws'
import { resetConfigForTests } from '../config/env.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { makeObjectInstance, makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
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
  nextOfType,
  snapshotIds,
  type EnteredSession,
  type HarnessAccount,
  type MongoRepos,
  type MongoSocketApp,
} from './mongoSocketHarness.testutil.js'

/**
 * 줘 명령 라이브 월드 통합 테스트(item-give-command 스펙 §3.8 "실소켓 통합 1개", #343) — 실 소켓·실 Mongo
 * 하네스(`mongoSocketHarness.testutil`) 위에서 같은 방 세 사람(X 주는 사람·Y 받는 사람·Z 관찰자)이
 * 프로덕션 조립 경로(`buildApp` → `buildGameCommandDeps` → `item:give`·`item:giveGold`)로 명령을 주고받는다.
 *
 * SaveEngine은 FakeClock이라 주기 flush가 돌지 않는다 — 영속은 오직 `shutdown()`이다. 물건 주기는 objects
 * 문서 owner 교체 한 건(D7), 금화 주기는 두 캐릭터 문서 마킹(D8)이므로 flush 뒤 DB로 owner와 금화 합을 본다.
 */

const ROOM = 300
const X = 'give-live-x'
const Y = 'give-live-y'
const Z = 'give-live-z'
const X_NAME = '철수'
const Y_NAME = '영희'
const Z_NAME = '민수'
const START_GOLD = 1000
const APPLE_ID = 'give-live-apple'
const ANVIL_ID = 'give-live-anvil'

interface Person {
  readonly id: string
  readonly name: string
  readonly cookie: string
  readonly accountId: string
}

const PEOPLE: readonly Person[] = [X, Y, Z].map((id, i) => ({
  id,
  name: [X_NAME, Y_NAME, Z_NAME][i] ?? id,
  cookie: `${id}-cookie`,
  accountId: `${id}-account`,
}))

const ACCOUNTS: readonly HarnessAccount[] = PEOPLE.map((p) => ({
  cookie: p.cookie,
  accountId: p.accountId,
  character: { characterId: p.id, name: p.name, class: 4, race: 1, level: 7 },
}))

let mongo: MongoTestDb
let repos: MongoRepos

beforeAll(async () => {
  mongo = await createMongoTestDb('muhan_give_live_world_test')
  repos = await createMongoRepos(mongo.db, makeTemplateIndex([]), { warn: vi.fn() })
}, 60_000)

afterAll(async () => {
  await mongo.cleanup()
})

/** 진입한 한 사람 — 소켓과 프레임 리더. */
interface Joined {
  readonly client: WebSocket
  readonly s: EnteredSession
}

describe('줘 명령 → 세 수신자 이벤트·write-behind (실 소켓 · 실 Mongo)', () => {
  let savedEnv: NodeJS.ProcessEnv
  let apps: MongoSocketApp[]

  beforeEach(async () => {
    await Promise.all([
      mongo.db.collection('characters').deleteMany({}),
      mongo.db.collection('objects').deleteMany({}),
    ])
    for (const p of PEOPLE) {
      await repos.characters.insert(
        makeCharacter({
          _id: p.id,
          name: p.name,
          accountId: p.accountId,
          currentRoom: ROOM,
          gold: START_GOLD,
        }),
      )
    }
    // 재접속 grace를 스키마 최소값(1ms)으로 낮춰 close 뒤 엔트리가 곧 해제되게 한다(형제 스위트 관례).
    savedEnv = { ...process.env }
    process.env.MONGODB_URI = 'mongodb://localhost:27017'
    process.env.WS_ALLOWED_ORIGINS = DEFAULT_TEST_ORIGIN
    process.env.WS_RECONNECT_GRACE_MS = '1'
    resetConfigForTests()
    apps = []
  })

  afterEach(async () => {
    await closeApps(apps)
    process.env = savedEnv
    resetConfigForTests()
    vi.clearAllMocks()
  })

  /** X 소유 물건 한 건을 저장소에 심는다. */
  async function seedObject(id: string, name: string, weight: number): Promise<void> {
    await repos.objects.insert(
      makeObjectInstance({
        _id: id,
        name,
        keys: [name],
        weight,
        owner: { type: 'character', id: X },
      }),
    )
  }

  /** 새 앱을 같은 Mongo 위에 띄운다. */
  async function startApp(): Promise<{ h: MongoSocketApp; url: string }> {
    const h = buildMongoSocketApp(repos, [makeRoom({ roomId: ROOM, name: '광장' })], ACCOUNTS, {
      warn: vi.fn(),
      error: vi.fn(),
    })
    apps.push(h)
    return { h, url: await listen(h) }
  }

  /** 한 사람이 새 소켓으로 진입한다(fresh 진입 단정). */
  async function join(url: string, p: Person): Promise<Joined> {
    const client = connect(url, p.cookie)
    const s = await enterWorld(client, p.id)
    expect(s.entered).toMatchObject({ type: 'session:entered', characterId: p.id })
    expect(s.inventory).toMatchObject({ type: 'inventory:snapshot', reason: 'entry' })
    return { client, s }
  }

  /** 앱을 띄우고 X·Y·Z 순으로 같은 방에 진입한다. */
  async function joinAll(): Promise<{
    h: MongoSocketApp
    url: string
    x: Joined
    y: Joined
    z: Joined
  }> {
    const { h, url } = await startApp()
    const x = await join(url, PEOPLE[0] as Person)
    const y = await join(url, PEOPLE[1] as Person)
    const z = await join(url, PEOPLE[2] as Person)
    return { h, url, x, y, z }
  }

  function send(client: WebSocket, command: ClientCommand): void {
    client.send(JSON.stringify(command))
  }

  /** 세 소켓을 닫고 엔트리 해제를 기다린 뒤 dirty를 flush한다. */
  async function closeAllAndFlush(h: MongoSocketApp, joined: readonly Joined[]): Promise<void> {
    for (const [i, j] of joined.entries()) {
      await closeAndWaitForRelease(h, j.client, (PEOPLE[i] as Person).id, ROOM)
    }
    await h.saveEngine.shutdown()
  }

  async function dbObject(id: string): Promise<ObjectInstance | null> {
    return mongo.db.collection<ObjectInstance>('objects').findOne({ _id: id })
  }

  async function dbGold(id: string): Promise<number> {
    const doc = await mongo.db.collection<Character>('characters').findOne({ _id: id })
    if (doc === null) throw new Error(`캐릭터 문서가 없다: ${id}`)
    return doc.gold
  }

  it('T6.2 물건 주기 — 세 수신자 이벤트, flush 뒤 owner = Y, Y 재접속 스냅샷에 실린다', async () => {
    await seedObject(APPLE_ID, '사과', 1)
    const { h, x, y, z } = await joinAll()
    expect(snapshotIds(x.s.inventory)).toEqual([APPLE_ID])
    expect(snapshotIds(y.s.inventory)).toEqual([])

    send(x.client, { type: 'item:give', target: '사과', recipient: Y_NAME, id: 'gv1' })

    expect(await nextOfType(x.s.reader, 'inventory:removed')).toEqual({
      type: 'inventory:removed',
      ids: [APPLE_ID],
    })
    expect(await x.s.reader.next()).toEqual({
      type: 'item:given',
      recipientName: Y_NAME,
      recipientKind: 'player',
      itemName: '사과',
      amount: null,
    })
    expect(await nextOfType(y.s.reader, 'inventory:added')).toMatchObject({
      type: 'inventory:added',
      item: { id: APPLE_ID, name: '사과' },
      index: 0,
    })
    expect(await y.s.reader.next()).toEqual({
      type: 'item:received',
      giverName: X_NAME,
      itemName: '사과',
      amount: null,
    })
    expect(await nextOfType(z.s.reader, 'item:giveObserved')).toEqual({
      type: 'item:giveObserved',
      giverName: X_NAME,
      recipientName: Y_NAME,
      recipientKind: 'player',
      itemName: '사과',
      amount: null,
    })

    await closeAllAndFlush(h, [x, y, z])
    const docs = await mongo.db
      .collection<ObjectInstance>('objects')
      .find({ _id: APPLE_ID })
      .toArray()
    expect(docs).toHaveLength(1)
    expect(docs[0]?.owner).toEqual({ type: 'character', id: Y })

    // 같은 Mongo 위의 새 앱(재시작) — Y의 새 세션 진입 스냅샷이 저장소에서 읽은 사과를 싣고, X에게는 없다.
    const second = await startApp()
    const reY = await join(second.url, PEOPLE[1] as Person)
    expect(snapshotIds(reY.s.inventory)).toEqual([APPLE_ID])
    const reX = await join(second.url, PEOPLE[0] as Person)
    expect(snapshotIds(reX.s.inventory)).toEqual([])
  })

  it('T6.3 금화 주기 — X·Y character:stats, flush 뒤 두 캐릭터 문서 금화 합 불변', async () => {
    const { h, x, y, z } = await joinAll()

    send(x.client, { type: 'item:giveGold', amount: 100, recipient: Y_NAME, id: 'gg1' })

    expect(await nextOfType(x.s.reader, 'item:given')).toEqual({
      type: 'item:given',
      recipientName: Y_NAME,
      recipientKind: 'player',
      itemName: null,
      amount: 100,
    })
    expect(await x.s.reader.next()).toMatchObject({
      type: 'character:stats',
      gold: START_GOLD - 100,
    })
    expect(await nextOfType(y.s.reader, 'item:received')).toEqual({
      type: 'item:received',
      giverName: X_NAME,
      itemName: null,
      amount: 100,
    })
    expect(await y.s.reader.next()).toMatchObject({
      type: 'character:stats',
      gold: START_GOLD + 100,
    })
    expect(await nextOfType(z.s.reader, 'item:giveObserved')).toMatchObject({
      recipientName: Y_NAME,
      amount: 100,
    })

    await closeAllAndFlush(h, [x, y, z])
    const xGold = await dbGold(X)
    const yGold = await dbGold(Y)
    expect(xGold).toBe(START_GOLD - 100)
    expect(yGold).toBe(START_GOLD + 100)
    expect(xGold + yGold).toBe(START_GOLD * 2)
  })

  it('T6.4 무게 초과 받는 사람 — rule_rejected 원문(받는 사람 이름)과 correlationId, owner는 그대로', async () => {
    await seedObject(ANVIL_ID, '모루', 100_000)
    const { h, x, y, z } = await joinAll()

    send(x.client, { type: 'item:give', target: '모루', recipient: Y_NAME, id: 'gv2' })

    expect(await nextOfType(x.s.reader, 'error')).toEqual({
      type: 'error',
      code: 'rule_rejected',
      message: `${Y_NAME}은(는) 더이상 가질 수 없습니다.`,
      correlationId: 'gv2',
    })
    expect(h.liveRegistry.get(X)?.inventory.map((o) => o._id)).toEqual([ANVIL_ID])
    expect(h.liveRegistry.get(Y)?.inventory).toEqual([])
    expect(h.saveEngine.peekPending('objects', ANVIL_ID)).toBeUndefined()

    await closeAllAndFlush(h, [x, y, z])
    expect((await dbObject(ANVIL_ID))?.owner).toEqual({ type: 'character', id: X })
  })
})
