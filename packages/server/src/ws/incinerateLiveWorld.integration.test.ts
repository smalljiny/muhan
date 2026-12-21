import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest'
import type { Character, ClientCommand, ObjectInstance } from 'shared'
import type { WebSocket } from 'ws'

// 행운 굴림 결정성 — `autoFleeLiveWorld.integration.test.ts`와 같은 문서화된 예외(defaultCombatRng export만 교체).
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import { combatRngScript } from './scriptedCombatRng.testutil.js'
import { resetConfigForTests } from '../config/env.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { makeObjectInstance, makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { SHARP } from '../items/taxonomy.js'
import { FIGHTER, THIEF } from '../combat/constants.js'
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
 * 태워·감정 라이브 월드 통합 테스트(item-burn-appraise 스펙 §3.3·§3.8 "실소켓 통합", #343) — 실 소켓·실 Mongo
 * 하네스 위에서 같은 방 두 사람(X 도둑·Z 관찰자)이 프로덕션 조립 경로(`buildApp` → `buildGameCommandDeps` →
 * `item:incinerate`·`info:query{action:'appraise'}`)로 명령을 주고받는다.
 *
 * - SaveEngine은 FakeClock이라 영속은 오직 `shutdown()`이다. 태우기는 캐릭터 문서 마킹(보상)과 물건 툼스톤 한 건이다.
 * - 하네스 월드 틱(`now`)은 늘 0이다 — 두 번째 태우기는 같은 틱 재시도가 되어 대기 2초 거부를 받는다.
 * - 행운 식 `(wallClockSec + rng(1,100)) % 250 === 9`는 `Date`만 가짜로 둔 벽시계와 스크립트 굴림으로 고정한다.
 *   실제 시각을 쓰면 굴림 값을 고정해도 결과가 시각에 따라 바뀌므로 모든 태우기를 가짜 `Date` 안에서 보낸다.
 */

const ROOM = 310
const X = 'incinerate-live-x'
const Z = 'incinerate-live-z'
const X_NAME = '철수'
const Z_NAME = '민수'
const START_GOLD = 1000
const APPLE_ID = 'incinerate-live-apple'
const APPLE2_ID = 'incinerate-live-apple2'
const SWORD_ID = 'incinerate-live-sword'
/** 벽시계 epoch 초 — 250의 배수라 `% 250`이 0이다. */
const WALL_CLOCK_SEC = 1_800_000_000
/** 행운 굴림 값 — (0 + 9) % 250 === 9. */
const JACKPOT_ROLL = 9
/** 행운이 아닌 굴림 값 — (0 + 50) % 250 !== 9. */
const PLAIN_ROLL = 50

interface Person {
  readonly id: string
  readonly name: string
  readonly cookie: string
  readonly accountId: string
  readonly class: number
}

const PEOPLE: readonly Person[] = [
  { id: X, name: X_NAME, cookie: `${X}-cookie`, accountId: `${X}-account`, class: THIEF },
  { id: Z, name: Z_NAME, cookie: `${Z}-cookie`, accountId: `${Z}-account`, class: FIGHTER },
]
const PX = PEOPLE[0] as Person
const PZ = PEOPLE[1] as Person

const ACCOUNTS: readonly HarnessAccount[] = PEOPLE.map((p) => ({
  cookie: p.cookie,
  accountId: p.accountId,
  character: { characterId: p.id, name: p.name, class: p.class, race: 1, level: 7 },
}))

let mongo: MongoTestDb
let repos: MongoRepos

beforeAll(async () => {
  mongo = await createMongoTestDb('muhan_incinerate_live_world_test')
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

describe('태워·감정 → 본인·관찰자 이벤트·write-behind (실 소켓 · 실 Mongo)', () => {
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
          class: p.class,
          currentRoom: ROOM,
          gold: START_GOLD,
          experience: 0,
        }),
      )
    }
    // 재접속 grace를 스키마 최소값(1ms)으로 낮춰 close 뒤 엔트리가 곧 해제되게 한다(형제 스위트 관례).
    savedEnv = { ...process.env }
    process.env.MONGODB_URI = 'mongodb://localhost:27017'
    process.env.WS_ALLOWED_ORIGINS = DEFAULT_TEST_ORIGIN
    process.env.WS_RECONNECT_GRACE_MS = '1'
    resetConfigForTests()
    combatRngScript.reset()
    apps = []
  })

  afterEach(async () => {
    vi.useRealTimers()
    await closeApps(apps)
    process.env = savedEnv
    resetConfigForTests()
    combatRngScript.reset()
    vi.clearAllMocks()
  })

  /** X 소유 물건 한 건을 저장소에 심는다. */
  async function seedObject(overrides: Partial<ObjectInstance> & { _id: string }): Promise<void> {
    const name = overrides.name ?? '사과'
    await repos.objects.insert(
      makeObjectInstance({
        name,
        keys: [name],
        weight: 1,
        owner: { type: 'character', id: X },
        ...overrides,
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

  /** 앱을 띄우고 X·Z 순으로 같은 방에 진입한다. */
  async function joinBoth(): Promise<{ h: MongoSocketApp; url: string; x: Joined; z: Joined }> {
    const { h, url } = await startApp()
    const x = await join(url, PX)
    const z = await join(url, PZ)
    return { h, url, x, z }
  }

  function send(client: WebSocket, command: ClientCommand): void {
    client.send(JSON.stringify(command))
  }

  /** 행운 판정이 읽는 벽시계를 고정한다 — `Date`만 가짜로 두어 소켓·Mongo 타이머는 실제로 돈다. */
  function freezeWallClock(): void {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(WALL_CLOCK_SEC * 1000)
  }

  /** 두 소켓을 닫고 엔트리 해제를 기다린 뒤 dirty를 flush한다. */
  async function closeBothAndFlush(h: MongoSocketApp, joined: readonly Joined[]): Promise<void> {
    for (const [i, j] of joined.entries()) {
      await closeAndWaitForRelease(h, j.client, (PEOPLE[i] as Person).id, ROOM)
    }
    await h.saveEngine.shutdown()
  }

  async function dbObject(id: string): Promise<ObjectInstance | null> {
    return mongo.db.collection<ObjectInstance>('objects').findOne({ _id: id })
  }

  async function dbCharacter(id: string): Promise<Character> {
    const doc = await mongo.db.collection<Character>('characters').findOne({ _id: id })
    if (doc === null) throw new Error(`캐릭터 문서가 없다: ${id}`)
    return doc
  }

  it('T7.1 태우기 — 본인 3프레임·관찰자 통지, 같은 틱 재시도 거부, flush 뒤 툼스톤·보상, 재접속 소지품', async () => {
    await seedObject({ _id: APPLE_ID })
    await seedObject({ _id: APPLE2_ID })
    const { h, x, z } = await joinBoth()
    expect(snapshotIds(x.s.inventory)).toEqual([APPLE_ID, APPLE2_ID])

    freezeWallClock()
    combatRngScript.load([PLAIN_ROLL])
    send(x.client, { type: 'item:incinerate', target: '사과', id: 'bn1' })

    expect(await nextOfType(x.s.reader, 'inventory:removed')).toEqual({
      type: 'inventory:removed',
      ids: [APPLE_ID],
    })
    expect(await x.s.reader.next()).toEqual({
      type: 'item:incinerated',
      itemName: '사과',
      jackpot: false,
    })
    expect(await x.s.reader.next()).toMatchObject({
      type: 'character:stats',
      gold: START_GOLD + 4,
      experience: 1,
    })
    expect(await nextOfType(z.s.reader, 'item:incinerateObserved')).toEqual({
      type: 'item:incinerateObserved',
      actor: { characterId: X, name: X_NAME },
      itemName: '사과',
      jackpot: false,
    })
    expect(combatRngScript.remaining()).toBe(0)

    // 같은 월드 틱(하네스 now = 0)의 재시도 — 대기 2초가 남아 원문 거부, 남은 사과와 굴림은 그대로다.
    send(x.client, { type: 'item:incinerate', target: '사과', id: 'bn2' })
    expect(await nextOfType(x.s.reader, 'error')).toEqual({
      type: 'error',
      code: 'rule_rejected',
      message: '2초동안 기다리세요.',
      correlationId: 'bn2',
    })
    expect(h.liveRegistry.get(X)?.inventory.map((o) => o._id)).toEqual([APPLE2_ID])
    expect(combatRngScript.consumed()).toHaveLength(1)
    vi.useRealTimers()

    await closeBothAndFlush(h, [x, z])
    expect(await dbObject(APPLE_ID)).toBeNull()
    expect((await dbObject(APPLE2_ID))?.owner).toEqual({ type: 'character', id: X })
    const saved = await dbCharacter(X)
    expect(saved.gold).toBe(START_GOLD + 4)
    expect(saved.experience).toBe(1)

    // 같은 Mongo 위의 새 앱(재시작) — X의 진입 스냅샷에 태운 사과가 없다.
    const second = await startApp()
    const reX = await join(second.url, PX)
    expect(snapshotIds(reX.s.inventory)).toEqual([APPLE2_ID])
  })

  it('T7.2 감정 — 도둑 X는 info:result, Z에게는 전송 없음, 도둑 아닌 Z는 원문 거부', async () => {
    await seedObject({
      _id: SWORD_ID,
      name: '칼',
      type: SHARP,
      shotscur: 7,
      ndice: 2,
      sdice: 4,
      pdice: 1,
      adjustment: 0,
    })
    const { x, z } = await joinBoth()

    send(x.client, { type: 'info:query', action: 'appraise', target: '칼', id: 'ap1' })
    expect(await nextOfType(x.s.reader, 'info:result')).toEqual({
      type: 'info:result',
      action: 'appraise',
      item: '칼',
      shotscur: 7,
      category: 'weapon',
      weaponClass: 'sharp',
      dice: { sdice: 4, ndice: 2, pdice: 1, adjustment: 0 },
      armor: null,
      traits: [],
    })

    // Z의 감정 — Z가 받는 다음 프레임이 곧 자기 거부라 X의 감정이 Z에게 아무것도 보내지 않았음을 함께 본다.
    send(z.client, { type: 'info:query', action: 'appraise', target: '칼', id: 'ap2' })
    expect(await z.s.reader.next()).toEqual({
      type: 'error',
      code: 'rule_rejected',
      message: '도둑만 물건을 감정할수 있습니다.',
      correlationId: 'ap2',
    })
  })

  it('T7.3 행운 — X·Z jackpot: true, flush 뒤 금화 +100004·경험치 +11', async () => {
    await seedObject({ _id: APPLE_ID })
    const { h, x, z } = await joinBoth()

    freezeWallClock()
    combatRngScript.load([JACKPOT_ROLL])
    send(x.client, { type: 'item:incinerate', target: '사과', id: 'bn3' })

    expect(await nextOfType(x.s.reader, 'inventory:removed')).toEqual({
      type: 'inventory:removed',
      ids: [APPLE_ID],
    })
    expect(await x.s.reader.next()).toEqual({
      type: 'item:incinerated',
      itemName: '사과',
      jackpot: true,
    })
    expect(await x.s.reader.next()).toMatchObject({
      type: 'character:stats',
      gold: START_GOLD + 100_004,
      experience: 11,
    })
    expect(await nextOfType(z.s.reader, 'item:incinerateObserved')).toMatchObject({
      actor: { characterId: X, name: X_NAME },
      itemName: '사과',
      jackpot: true,
    })
    expect(combatRngScript.consumed()).toEqual([[1, 100, JACKPOT_ROLL]])
    vi.useRealTimers()

    await closeBothAndFlush(h, [x, z])
    expect(await dbObject(APPLE_ID)).toBeNull()
    const saved = await dbCharacter(X)
    expect(saved.gold).toBe(START_GOLD + 100_004)
    expect(saved.experience).toBe(11)
  })
})
