import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

// 굴림 결정성 — wiring이 `defaultCombatRng`를 하드코딩하므로 그 export만 스크립트 큐로 바꾼다
// (`searchTrackSocket.integration.test.ts`와 같은 문서화된 예외).
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import {
  StatIndex,
  bonusOf,
  type Character,
  type ClientCommand,
  type ObjectInstance,
  type ServerEvent,
} from 'shared'
import type { WebSocket } from 'ws'
import { combatRngScript } from './scriptedCombatRng.testutil.js'
import { resetConfigForTests } from '../config/env.js'
import { THIEF } from '../combat/constants.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { makeObjectInstance, makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { loadWorldGraph } from '../world/worldGraph.js'
import { PEEK_WAIT_SEC, peekChance, peekNoticeChance, stealChance } from '../world/peekSteal.js'
import { pleaseWaitMessage } from './castGates.js'
import { collectEvents } from './multiAccountLiveWorld.testutil.js'
import { DEFAULT_TEST_ORIGIN, waitFor } from './wsTestClient.testutil.js'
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

/*
 * 엿봐·훔쳐 실소켓 통합 테스트(peek-steal-skills Story 6, 기준 문서 엿봐·훔쳐 검증) — 실데이터 방 그래프 전체를 실 Mongo
 * 소켓 하네스에 싣고 프로덕션 조립 경로(`buildApp` → `buildGameCommandDeps`의 `peekSteal` 묶음 → 라우터 등록)로
 * 64번 방(쓰레기장)의 주정뱅이(레벨 4, 소지품 소주)를 엿보고 훔친다. 사람 대상 훔쳐 성공·실패와 엿봐 들킴은
 * 같은 방의 사람끼리 본다. 굴림만 스크립트 큐다(예산 초과·범위 밖·잔여를 모두 잡는다).
 *
 * 시계는 하네스 고정 `now = 0`이라 대기 재시도는 다른 도둑으로 한다. SaveEngine은 FakeClock이라 영속은
 * `shutdown()`뿐이다 — 소켓을 모두 닫은 뒤 flush해 objects 문서 owner를 DB에서 본다.
 */

const ROOM = 64
const CREATURE = '주정뱅이'
const SOJU = '소주'
const APPLE_ID = 'peek-steal-apple'
const BREAD_ID = 'peek-steal-bread'

interface Person {
  readonly id: string
  readonly name: string
  readonly overrides: Partial<Character>
}

const thief = (chaos: boolean): Partial<Character> => ({ class: THIEF, level: 1, chaos })
// A·B: 몬스터 대상 도둑, C: 몬스터 쪽 관찰자, D·G: 사람 대상 도둑, E: 사람 대상, F: 사람 쪽 관찰자.
const A: Person = { id: 'peek-steal-a', name: '홍길동', overrides: thief(false) }
const B: Person = { id: 'peek-steal-b', name: '임꺽정', overrides: thief(false) }
const C: Person = { id: 'peek-steal-c', name: '구경꾼', overrides: {} }
const D: Person = { id: 'peek-steal-d', name: '일지매', overrides: thief(true) }
const E: Person = { id: 'peek-steal-e', name: '장길산', overrides: thief(true) }
const F: Person = { id: 'peek-steal-f', name: '행인', overrides: {} }
const G: Person = { id: 'peek-steal-g', name: '전우치', overrides: thief(true) }
const PEOPLE: readonly Person[] = [A, B, C, D, E, F, G]

const ACCOUNTS: readonly HarnessAccount[] = PEOPLE.map((p) => ({
  cookie: `${p.id}-cookie`,
  accountId: `${p.id}-account`,
  character: { characterId: p.id, name: p.name, class: p.overrides.class ?? 4, race: 1, level: 1 },
}))

const ofType = <T extends ServerEvent['type']>(events: readonly ServerEvent[], type: T) =>
  events.filter((e): e is Extract<ServerEvent, { type: T }> => e.type === type)

let mongo: MongoTestDb
let repos: MongoRepos

beforeAll(async () => {
  mongo = await createMongoTestDb('muhan_peek_steal_socket_test')
  repos = await createMongoRepos(mongo.db, makeTemplateIndex([]), { warn: vi.fn() })
}, 60_000)

afterAll(async () => {
  await mongo.cleanup()
})

/** 진입한 한 사람 — 소켓과 진입 뒤 받은 모든 프레임. */
interface Joined {
  readonly client: WebSocket
  readonly events: ServerEvent[]
}

describe('엿봐·훔쳐 world:peek·world:steal — 실소켓 · 실 Mongo', () => {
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
          accountId: `${p.id}-account`,
          currentRoom: ROOM,
          level: 1,
          ...p.overrides,
        }),
      )
    }
    // E의 미착용 소지품 둘 — D가 사과를 훔치고, G가 빵을 노리다 실패한다.
    for (const [id, name] of [
      [APPLE_ID, '사과'],
      [BREAD_ID, '빵'],
    ] as const) {
      await repos.objects.insert(
        makeObjectInstance({
          _id: id,
          name,
          keys: [name],
          weight: 1,
          owner: { type: 'character', id: E.id },
        }),
      )
    }
    savedEnv = { ...process.env }
    process.env.MONGODB_URI = 'mongodb://localhost:27017'
    process.env.WS_ALLOWED_ORIGINS = DEFAULT_TEST_ORIGIN
    process.env.WS_RECONNECT_GRACE_MS = '1'
    resetConfigForTests()
    apps = []
  })

  afterEach(async () => {
    combatRngScript.reset()
    await closeApps(apps)
    process.env = savedEnv
    resetConfigForTests()
    vi.clearAllMocks()
  })

  async function joinAll(): Promise<{ h: MongoSocketApp; joined: Map<Person, Joined> }> {
    const h = buildMongoSocketApp(repos, [...loadWorldGraph().values()], ACCOUNTS, {
      warn: vi.fn(),
      error: vi.fn(),
    })
    apps.push(h)
    const url = await listen(h)
    const joined = new Map<Person, Joined>()
    for (const [i, p] of PEOPLE.entries()) {
      const client = connect(url, (ACCOUNTS[i] as HarnessAccount).cookie)
      await enterWorld(client, p.id)
      joined.set(p, { client, events: collectEvents(client) })
    }
    return { h, joined }
  }

  async function dbObject(id: string): Promise<ObjectInstance | null> {
    return mongo.db.collection<ObjectInstance>('objects').findOne({ _id: id })
  }

  it('64번 방 주정뱅이 엿봐·훔쳐와 사람 대상 훔쳐 성공·실패, 엿봐 들킴 — flush 뒤 문서 owner', async () => {
    const { h, joined } = await joinAll()
    const at = (p: Person): Joined => joined.get(p) as Joined
    const send = (p: Person, command: ClientCommand): void =>
      at(p).client.send(JSON.stringify(command))
    const room = h.worldGraph.get(ROOM)
    const drunk = room?.creatures.find((c) => c.name === CREATURE)
    // 전제 — 실데이터 64번 방 쓰레기장의 주정뱅이(레벨 4)가 소주 하나를 지닌다.
    expect(room?.name).toBe('쓰레기장')
    if (drunk === undefined) throw new Error('64번 방에 주정뱅이가 없다')
    expect(drunk.level).toBe(4)
    expect(drunk.inventory.map((item) => item.name)).toEqual([SOJU])
    // 전제 — 굴림 1은 엿봐·훔쳐 성공, 100은 실패이고 들킴 문턱을 넘는다(레벨 1 도둑, 민첩 시드 그대로).
    const dexBonus = bonusOf(makeCharacter().stats[StatIndex.dexterity])
    expect(peekChance({ level: 1, targetLevel: 4, class: THIEF })).toBeGreaterThanOrEqual(1)
    expect(peekChance({ level: 1, targetLevel: 1, class: THIEF })).toBeGreaterThanOrEqual(1)
    expect(peekNoticeChance(1)).toBeLessThan(100)
    const leaf = { questnum: 0, flags: '0000000000000000', contains: [] }
    for (const victimLevel of [4, 1]) {
      const chance = stealChance({
        actorClass: THIEF,
        actorLevel: 1,
        dexBonus,
        victimClass: 0,
        victimLevel,
        victimFlags: '0000000000000000',
        item: leaf,
      })
      expect(chance).toBeGreaterThanOrEqual(1)
      expect(chance).toBeLessThan(100)
    }

    // (1) A가 주정뱅이를 엿본다 — 성공 굴림 1, 들킴 굴림 1(문턱 안).
    combatRngScript.load([1, 1])
    send(A, { type: 'world:peek', target: CREATURE, id: 'p1' })
    await waitFor(() => ofType(at(A).events, 'world:peeked').length === 1)
    expect(combatRngScript.remaining()).toBe(0)
    expect(ofType(at(A).events, 'world:peeked')[0]).toEqual({
      type: 'world:peeked',
      outcome: 'seen',
      targetMale: true,
      items: [SOJU],
    })

    // (2) 곧바로 다시 엿봐 — 시계 0이라 대기로 거부되고 굴림이 없다.
    combatRngScript.load([])
    send(A, { type: 'world:peek', target: CREATURE, id: 'p2' })
    await waitFor(() => ofType(at(A).events, 'error').length === 1)
    expect(ofType(at(A).events, 'error')[0]).toEqual({
      type: 'error',
      code: 'rule_rejected',
      message: pleaseWaitMessage(PEEK_WAIT_SEC),
      correlationId: 'p2',
    })
    expect(combatRngScript.consumed()).toHaveLength(0)

    // (3) 소주가 남아 있을 때 B가 훔치다 실패 — 몬스터 적대에 B, 관찰자 C에게 통지.
    combatRngScript.load([100])
    send(B, { type: 'world:steal', target: SOJU, victim: CREATURE, id: 's1' })
    await waitFor(
      () =>
        ofType(at(B).events, 'world:stole').length === 1 &&
        ofType(at(C).events, 'world:stealObserved').length === 1,
    )
    expect(combatRngScript.remaining()).toBe(0)
    expect(ofType(at(B).events, 'world:stole')[0]).toEqual({
      type: 'world:stole',
      outcome: 'failed',
      victimKind: 'creature',
      itemName: SOJU,
    })
    expect(ofType(at(C).events, 'world:stealObserved')[0]).toEqual({
      type: 'world:stealObserved',
      actor: { characterId: B.id, name: B.name },
      victimName: CREATURE,
      victimKind: 'creature',
    })
    expect(drunk.enemies).toContain(B.id)
    expect(drunk.inventory).toHaveLength(1)

    // (4) A가 소주를 훔친다 — 성공 굴림 1, 몬스터 소지품 0, A 인벤에 추가.
    combatRngScript.load([1])
    send(A, { type: 'world:steal', target: SOJU, victim: CREATURE, id: 's2' })
    await waitFor(() => ofType(at(A).events, 'inventory:added').length === 1)
    expect(combatRngScript.remaining()).toBe(0)
    expect(ofType(at(A).events, 'world:stole')).toEqual([
      { type: 'world:stole', outcome: 'stolen', victimKind: 'creature', itemName: SOJU },
    ])
    const sojuId = ofType(at(A).events, 'inventory:added')[0]?.item.id
    expect(drunk.inventory).toHaveLength(0)
    expect(drunk.enemies).not.toContain(A.id)

    // (5) 사람 대상 성공 — D가 E의 사과를 훔친다. E는 소지품 델타만 받는다.
    combatRngScript.load([1])
    send(D, { type: 'world:steal', target: '사과', victim: E.name, id: 's3' })
    await waitFor(
      () =>
        ofType(at(D).events, 'inventory:added').length === 1 &&
        ofType(at(E).events, 'inventory:removed').length === 1,
    )
    expect(combatRngScript.remaining()).toBe(0)
    expect(ofType(at(D).events, 'world:stole')).toEqual([
      { type: 'world:stole', outcome: 'stolen', victimKind: 'player', itemName: '사과' },
    ])
    expect(ofType(at(D).events, 'inventory:added')[0]?.item.id).toBe(APPLE_ID)
    expect(ofType(at(E).events, 'inventory:removed')[0]).toEqual({
      type: 'inventory:removed',
      ids: [APPLE_ID],
    })
    expect(ofType(at(E).events, 'world:stealNoticed')).toHaveLength(0)

    // (6) 사람 대상 실패 — G가 E의 빵을 노린다. E·관찰자 F에게 통지.
    combatRngScript.load([100])
    send(G, { type: 'world:steal', target: '빵', victim: E.name, id: 's4' })
    await waitFor(
      () =>
        ofType(at(G).events, 'world:stole').length === 1 &&
        ofType(at(E).events, 'world:stealNoticed').length === 1 &&
        ofType(at(F).events, 'world:stealObserved').length === 2,
    )
    expect(combatRngScript.remaining()).toBe(0)
    expect(ofType(at(G).events, 'world:stole')[0]).toEqual({
      type: 'world:stole',
      outcome: 'failed',
      victimKind: 'player',
      itemName: '빵',
    })
    expect(ofType(at(E).events, 'world:stealNoticed')[0]).toEqual({
      type: 'world:stealNoticed',
      actor: { characterId: G.id, name: G.name },
      itemName: '빵',
    })
    expect(ofType(at(F).events, 'world:stealObserved')[1]).toEqual({
      type: 'world:stealObserved',
      actor: { characterId: G.id, name: G.name },
      victimName: E.name,
      victimKind: 'player',
    })
    // 대상은 관찰 이벤트를 따로 받지 않는다.
    expect(ofType(at(E).events, 'world:stealObserved')).toHaveLength(1)

    // (7) 엿봐 들킴 — G가 E를 엿보다 들킨다(성공 굴림 1, 들킴 굴림 100).
    combatRngScript.load([1, 100])
    send(G, { type: 'world:peek', target: E.name, id: 'p3' })
    await waitFor(
      () =>
        ofType(at(G).events, 'world:peeked').length === 1 &&
        ofType(at(E).events, 'world:peekNoticed').length === 1 &&
        ofType(at(F).events, 'world:peekObserved').length === 1,
    )
    expect(combatRngScript.remaining()).toBe(0)
    expect(ofType(at(G).events, 'world:peeked')[0]).toMatchObject({
      outcome: 'seen',
      items: ['빵'],
    })
    expect(ofType(at(E).events, 'world:peekNoticed')[0]).toEqual({
      type: 'world:peekNoticed',
      actor: { characterId: G.id, name: G.name },
    })
    expect(ofType(at(F).events, 'world:peekObserved')[0]).toEqual({
      type: 'world:peekObserved',
      actor: { characterId: G.id, name: G.name },
      targetName: E.name,
      targetKind: 'player',
    })
    expect(ofType(at(E).events, 'world:peekObserved')).toHaveLength(0)

    // (8) 모두 내보내고 flush — 훔친 소주는 A의 새 문서, 사과는 D로 owner 교체, 빵은 E 그대로.
    for (const p of PEOPLE) await closeAndWaitForRelease(h, at(p).client, p.id, ROOM)
    await h.saveEngine.shutdown()
    if (sojuId === undefined) throw new Error('소주 inventory:added가 없다')
    expect(await dbObject(sojuId)).toMatchObject({
      name: SOJU,
      owner: { type: 'character', id: A.id },
    })
    expect((await dbObject(APPLE_ID))?.owner).toEqual({ type: 'character', id: D.id })
    expect((await dbObject(BREAD_ID))?.owner).toEqual({ type: 'character', id: E.id })
  }, 30_000)
})
