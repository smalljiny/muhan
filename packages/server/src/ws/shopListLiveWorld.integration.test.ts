import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest'
import type { ClientCommand } from 'shared'
import { THIEF } from '../combat/constants.js'
import { resetConfigForTests } from '../config/env.js'
import { makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { MISC, MISSILE, POTION } from '../items/taxonomy.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { makeItem, makeRoom, NO_FLAGS, roomFlags } from '../world/roomFixtures.testutil.js'
import { RSHOPP } from '../world/roomFlags.js'
import {
  buildMongoSocketApp,
  closeApps,
  connect,
  createMongoRepos,
  enterWorld,
  listen,
  nextOfType,
  type HarnessAccount,
  type MongoRepos,
  type MongoSocketApp,
} from './mongoSocketHarness.testutil.js'
import { DEFAULT_TEST_ORIGIN } from './wsTestClient.testutil.js'

/**
 * 품목의 종류 통합 시험(shop-item-kinds 스펙 §3.4) — 실 소켓·실 Mongo 하네스 위에서 도둑이 상점의 `품목`을 보고,
 * 산 물건을 `감정`한 종류가 품목에 실린 종류와 같은지 본다. 상점 명령의 나머지 흐름은 소켓 없이
 * `shopLiveWorld.integration.test.ts`가 본다.
 */

const SHOP = 320
const STOCK = SHOP + 1
const BUYER = 'shop-list-live-buyer'
const BUYER_NAME = '철수'
const COOKIE = `${BUYER}-cookie`
const ACCOUNT_ID = `${BUYER}-account`

const ACCOUNTS: readonly HarnessAccount[] = [
  {
    cookie: COOKIE,
    accountId: ACCOUNT_ID,
    character: { characterId: BUYER, name: BUYER_NAME, class: THIEF, race: 1, level: 7 },
  },
]

/** 창고에 둔 물건. 무게와 내구도는 사는 데 걸리지 않는 값이다. */
function stock(instanceId: string, name: string, type: number, value: number) {
  return makeItem(instanceId, name, NO_FLAGS, [], { keys: [name], type, value, weight: 1 })
}

let mongo: MongoTestDb
let repos: MongoRepos

beforeAll(async () => {
  mongo = await createMongoTestDb('muhan_shop_list_live_world_test')
  repos = await createMongoRepos(mongo.db, makeTemplateIndex([]), { warn: vi.fn() })
}, 60_000)

afterAll(async () => {
  await mongo.cleanup()
})

describe('품목의 종류 (실 소켓 · 실 Mongo)', () => {
  let savedEnv: NodeJS.ProcessEnv
  let apps: MongoSocketApp[]

  beforeEach(async () => {
    await Promise.all([
      mongo.db.collection('characters').deleteMany({}),
      mongo.db.collection('objects').deleteMany({}),
    ])
    await repos.characters.insert(
      makeCharacter({
        _id: BUYER,
        name: BUYER_NAME,
        accountId: ACCOUNT_ID,
        class: THIEF,
        currentRoom: SHOP,
        gold: 1000,
      }),
    )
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

  it('품목이 방 순서대로 종류를 싣고, 산 물건을 감정한 종류와 같다', async () => {
    const h = buildMongoSocketApp(
      repos,
      [
        makeRoom({ roomId: SHOP, name: '상점', flags: roomFlags(RSHOPP) }),
        makeRoom({
          roomId: STOCK,
          name: '창고',
          items: [
            stock('stock-bow', '활', MISSILE, 30),
            stock('stock-potion', '물약', POTION, 20),
            stock('stock-gem', '보석', MISC, 10),
          ],
        }),
      ],
      ACCOUNTS,
      { warn: vi.fn(), error: vi.fn() },
    )
    apps.push(h)
    const client = connect(await listen(h), COOKIE)
    const { reader } = await enterWorld(client, BUYER)
    const send = (command: ClientCommand): void => client.send(JSON.stringify(command))

    send({ type: 'item:shop', action: 'list', id: 'list' })
    expect(await reader.next()).toEqual({
      type: 'shop:list',
      items: [
        { name: '활', price: 30, kind: 'missile' },
        { name: '물약', price: 20, kind: 'potion' },
        { name: '보석', price: 10, kind: null },
      ],
    })

    for (const [name, expected] of [
      ['활', { category: 'weapon', weaponClass: 'missile' }],
      ['물약', { category: 'potion', weaponClass: null }],
    ] as const) {
      send({ type: 'item:shop', action: 'buy', target: name, id: `buy-${name}` })
      expect(await nextOfType(reader, 'shop:result')).toMatchObject({ action: 'buy', item: name })
      send({ type: 'info:query', action: 'appraise', target: name, id: `appraise-${name}` })
      expect(await reader.next()).toMatchObject({
        type: 'info:result',
        action: 'appraise',
        item: name,
        ...expected,
      })
    }
  })
})
