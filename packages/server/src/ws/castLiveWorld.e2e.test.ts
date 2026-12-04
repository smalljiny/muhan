import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest'
import { emptySpellStore, setKnown } from 'shared'

// 굴림 결정성 — `castLiveWorld.integration.test.ts`와 같은 문서화된 예외(defaultCombatRng export만 교체).
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import { combatRngScript } from './scriptedCombatRng.testutil.js'
import { resetConfigForTests } from '../config/env.js'
import { MAGE } from '../combat/constants.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { makeCreature, makeRoom } from '../world/roomFixtures.testutil.js'
import { CAST_OK, SHURTS, SHURTS_MAX, SHURTS_OSP } from './castFixtures.testutil.js'
import { DEFAULT_TEST_ORIGIN } from './wsTestClient.testutil.js'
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

/**
 * 주문 시전 end-to-end(스펙 G7) — 실 TCP 소켓으로 `progress:cast{spell, target}`을 보내 본인이
 * `magic:cast{outcome:'hit'}` → `character:stats`를 순서대로 받고, 같은 방 관찰자가 `magic:observed`를
 * 받는지 확인한다. 플러그인의 `cast: wiring.castDeps` 등록 한 줄이 사라지면 첫 프레임이 `error{unknown_type}`
 * 으로 바뀌어 실패한다.
 *
 * 조립은 실 Mongo 소켓 하네스(`mongoSocketHarness.testutil`)를 그대로 쓴다 — 새 하네스를 만들지 않는다.
 * 굴림은 `vi.mock`이 `defaultCombatRng`를 스크립트 큐로 바꿔 고정한다.
 *
 * 굴림 예산(MAGE 레벨7 삭풍 몬스터 명중): spell_fail `rng(1,100)` 1 + 피해 `rng(1,8)` 1.
 */

const ROOM_ID = 300
const CREATURE_ID = `${ROOM_ID}:c0`
const CREATURE_NAME = '고블린'
/** 삭풍 최대 피해로도 죽지 않는 HP — 처치 분기(world:room 추가)를 배제한다. */
const CREATURE_HP = 1000
/** 몬스터 보유 경험치 — 이 시나리오에서는 처치가 없어 값 자체는 결과에 영향을 주지 않는다. */
const CREATURE_EXP = 1000

const CASTER = 'cast-e2e-char'
const CASTER_NAME = '무한술사'
const CASTER_COOKIE = 'cast-e2e-cookie'
const CASTER_ACCOUNT = 'cast-e2e-account'
const OBSERVER = 'cast-e2e-observer'
const OBSERVER_NAME = '무한구경꾼'
const OBSERVER_COOKIE = 'cast-e2e-observer-cookie'
const OBSERVER_ACCOUNT = 'cast-e2e-observer-account'
/** 관찰자 class — 전투에 참여하지 않으므로 시전 가능 여부와 무관한 비-MAGE(4)로 둔다. */
const OBSERVER_CLASS = 4
const OBSERVER_LEVEL = 7

const CASTER_LEVEL = 7
const CASTER_MP = 50
/**
 * 고정 굴림의 기대 피해 — `dice(1, 8, 0 + bns)`에 굴림 8. bns = intBonus(지능 10 → bonus[10] = 0)
 * + trunc(mprofic(MAGE, WIND 숙련 0) = 0 / k) = 0, 방 상성 플래그 없음, 몬스터 MRMAGI 없음 → 8.
 */
const EXPECTED_DAMAGE = 8

const ACCOUNTS: readonly HarnessAccount[] = [
  {
    cookie: CASTER_COOKIE,
    accountId: CASTER_ACCOUNT,
    character: {
      characterId: CASTER,
      name: CASTER_NAME,
      class: MAGE,
      race: 1,
      level: CASTER_LEVEL,
    },
  },
  {
    cookie: OBSERVER_COOKIE,
    accountId: OBSERVER_ACCOUNT,
    character: {
      characterId: OBSERVER,
      name: OBSERVER_NAME,
      class: OBSERVER_CLASS,
      race: 1,
      level: OBSERVER_LEVEL,
    },
  },
]

let mongo: MongoTestDb
let repos: MongoRepos

beforeAll(async () => {
  mongo = await createMongoTestDb('muhan_cast_live_world_e2e_test')
  repos = await createMongoRepos(mongo.db, makeTemplateIndex([]), { warn: vi.fn() })
}, 60_000)

afterAll(async () => {
  await mongo.cleanup()
})

describe('주문 시전 end-to-end (실 소켓)', () => {
  let savedEnv: NodeJS.ProcessEnv
  let apps: MongoSocketApp[]

  beforeEach(async () => {
    await mongo.db.collection('characters').deleteMany({})
    await repos.characters.insert(
      makeCharacter({
        _id: CASTER,
        name: CASTER_NAME,
        accountId: CASTER_ACCOUNT,
        currentRoom: ROOM_ID,
        class: MAGE,
        level: CASTER_LEVEL,
        mpCurrent: CASTER_MP,
        spells: setKnown(emptySpellStore(), SHURTS),
      }),
    )
    await repos.characters.insert(
      makeCharacter({
        _id: OBSERVER,
        name: OBSERVER_NAME,
        accountId: OBSERVER_ACCOUNT,
        currentRoom: ROOM_ID,
      }),
    )
    savedEnv = { ...process.env }
    process.env.MONGODB_URI = 'mongodb://localhost:27017'
    process.env.WS_ALLOWED_ORIGINS = DEFAULT_TEST_ORIGIN
    process.env.WS_RECONNECT_GRACE_MS = '60000'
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

  it('progress:cast 왕복 — 본인은 magic:cast{hit} → character:stats, 관찰자는 magic:observed를 받는다', async () => {
    const creature = makeCreature(CREATURE_ID, CREATURE_NAME, {
      hpmax: CREATURE_HP,
      hpcur: CREATURE_HP,
      experience: CREATURE_EXP,
    })
    const room = makeRoom({ roomId: ROOM_ID, name: '수련장', creatures: [creature] })
    const h = buildMongoSocketApp(repos, [room], ACCOUNTS, { warn: vi.fn(), error: vi.fn() })
    apps.push(h)
    const url = await listen(h)

    // 관찰자를 먼저 들여보내 시전자 리더에 관찰자 진입 프레임이 끼지 않게 한다.
    const observer = await enterWorld(connect(url, OBSERVER_COOKIE), OBSERVER)
    expect(observer.entered).toMatchObject({ type: 'session:entered', characterId: OBSERVER })
    const casterClient = connect(url, CASTER_COOKIE)
    const caster = await enterWorld(casterClient, CASTER)
    expect(caster.entered).toMatchObject({ type: 'session:entered', characterId: CASTER })
    expect(caster.room).toMatchObject({ type: 'world:room', roomId: ROOM_ID })

    combatRngScript.load([CAST_OK, SHURTS_MAX])
    casterClient.send(
      JSON.stringify({ type: 'progress:cast', spell: '삭풍', target: CREATURE_NAME }),
    )

    const cast = await caster.reader.next()
    expect(cast).toMatchObject({
      type: 'magic:cast',
      outcome: 'hit',
      spellName: '삭풍',
      targetName: CREATURE_NAME,
      damage: EXPECTED_DAMAGE,
      killed: false,
    })
    const stats = await caster.reader.next()
    expect(stats).toMatchObject({
      type: 'character:stats',
      mpCurrent: CASTER_MP - SHURTS_OSP.mp,
    })
    expect(combatRngScript.remaining()).toBe(0)

    // 피해가 라이브 몬스터 HP에 반영됐다.
    expect(room.creatures.find((c) => c.instanceId === CREATURE_ID)?.hpcur).toBe(
      CREATURE_HP - EXPECTED_DAMAGE,
    )

    const observed = await nextOfType(observer.reader, 'magic:observed')
    expect(observed).toMatchObject({
      actor: { characterId: CASTER, name: CASTER_NAME },
      spellName: '삭풍',
      target: { kind: 'creature', name: CREATURE_NAME },
      killed: false,
    })
  })
})
