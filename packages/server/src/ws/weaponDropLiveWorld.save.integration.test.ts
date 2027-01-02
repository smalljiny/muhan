import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest'
import type { WebSocket } from 'ws'

// 굴림 결정성 — `weaponProficiencyLiveWorld.save.integration.test.ts`와 같은 문서화된 예외(defaultCombatRng export만 교체).
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import { FIGHTER } from '../combat/constants.js'
import { resetConfigForTests } from '../config/env.js'
import { makeObjectInstance, makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { SHARP, WIELD, WIELD_SLOT } from '../items/taxonomy.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { makeCreature, makeRoom } from '../world/roomFixtures.testutil.js'
import {
  buildMongoSocketApp,
  closeAndWaitForRelease,
  closeApps,
  connect,
  createMongoRepos,
  enterWorld,
  listen,
  nextOfType,
  type EnteredSession,
  type HarnessAccount,
  type MongoRepos,
  type MongoSocketApp,
} from './mongoSocketHarness.testutil.js'
import { combatRngScript } from './scriptedCombatRng.testutil.js'
import { DEFAULT_TEST_ORIGIN } from './wsTestClient.testutil.js'

/** 떨어뜨린 무기의 착용 해제가 저장되고 다시 접속해도 남는다(스펙 G1). 영속은 오직 `shutdown()`이다. */

const ROOM_ID = 400
const CREATURE_NAME = '고블린'
const CHAR = 'weapon-drop-char'
const COOKIE = 'weapon-drop-cookie'
const ACCOUNT = 'weapon-drop-account'
const SWORD = 'weapon-drop-sword'

const ACCOUNTS: readonly HarnessAccount[] = [
  {
    cookie: COOKIE,
    accountId: ACCOUNT,
    character: { characterId: CHAR, name: '무한검객', class: FIGHTER, race: 1, level: 7 },
  },
]

/** 명중 → 무기 주사위 → 크리 → 불발. */
const DROP_STRIKE = [30, 8, 50, 1]

let mongo: MongoTestDb
let repos: MongoRepos

beforeAll(async () => {
  mongo = await createMongoTestDb('muhan_weapon_drop_save_test')
  repos = await createMongoRepos(mongo.db, makeTemplateIndex([]), { warn: vi.fn() })
}, 60_000)

afterAll(async () => {
  await mongo.cleanup()
})

describe('무기 떨굼 → 저장 → 재접속 (실 소켓 · 실 Mongo)', () => {
  let savedEnv: NodeJS.ProcessEnv
  let apps: MongoSocketApp[]

  beforeEach(async () => {
    await repos.characters.insert(
      makeCharacter({
        _id: CHAR,
        name: '무한검객',
        accountId: ACCOUNT,
        currentRoom: ROOM_ID,
        class: FIGHTER,
      }),
    )
    await repos.objects.insert(
      makeObjectInstance({
        _id: SWORD,
        owner: { type: 'character', id: CHAR },
        name: '장검',
        type: SHARP,
        wearflag: WIELD,
        slot: WIELD_SLOT,
        equipped: true,
        ndice: 1,
        sdice: 10,
        shotscur: 10,
        shotsmax: 10,
      }),
    )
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
    combatRngScript.reset()
    vi.clearAllMocks()
  })

  interface Session {
    readonly h: MongoSocketApp
    readonly client: WebSocket
    readonly s: EnteredSession
  }

  /** 새 앱(재시작)을 같은 Mongo 위에 띄우고 들어간다. */
  async function startAndEnter(): Promise<Session> {
    const creature = makeCreature(`${ROOM_ID}:c0`, CREATURE_NAME, { hpmax: 1000, hpcur: 1000 })
    const room = makeRoom({ roomId: ROOM_ID, name: '수련장', creatures: [creature] })
    const h = buildMongoSocketApp(repos, [room], ACCOUNTS, { warn: vi.fn(), error: vi.fn() })
    apps.push(h)
    const client = connect(await listen(h), COOKIE)
    const s = await enterWorld(client, CHAR)
    expect(s.entered).toMatchObject({ type: 'session:entered', characterId: CHAR })
    return { h, client, s }
  }

  it('떨어뜨리고 나갔다가 다시 들어오면 소지품 스냅샷에 벗은 채로 있다', async () => {
    const first = await startAndEnter()
    expect(first.s.inventory).toMatchObject({
      items: [{ id: SWORD, equipped: true, slot: WIELD_SLOT }],
    })

    combatRngScript.load(DROP_STRIKE)
    first.client.send(JSON.stringify({ type: 'combat:attack', target: CREATURE_NAME }))
    expect(await nextOfType(first.s.reader, 'combat:attacked')).toMatchObject({ fumble: true })
    expect(combatRngScript.remaining()).toBe(0)
    await closeAndWaitForRelease(first.h, first.client, CHAR, ROOM_ID)
    await first.h.saveEngine.shutdown()

    const second = await startAndEnter()

    expect(second.s.inventory).toMatchObject({
      type: 'inventory:snapshot',
      reason: 'entry',
      items: [{ id: SWORD, equipped: false, slot: null }],
    })
  })
})
