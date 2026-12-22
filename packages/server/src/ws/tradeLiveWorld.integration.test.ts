import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest'
import { TRADE_TEXT, type ClientCommand, type ObjectInstance, type ServerEvent } from 'shared'
import type { WebSocket } from 'ws'
import { resetConfigForTests } from '../config/env.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import {
  makeObjectInstance,
  makeObjectTemplate,
  makeTemplateIndex,
} from '../items/objectFixtures.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { MTRADE } from '../world/hexFlags.js'
import { flagsHex, makeCreature, makeRoom } from '../world/roomFixtures.testutil.js'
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
 * 교환 라이브 월드 통합 테스트(item-trade-command 스펙 §3.10 "실소켓 통합", #343) — 실 소켓·실 Mongo 하네스 위에서
 * 프로덕션 조립 경로(`buildApp` → `buildGameCommandDeps` → `item:trade`)를 관통한다.
 *
 * - 방에 교역 몬스터 '허준'(원하는 산삼·이빨, 산삼 짝만 보상 비약), 임무 보상 몬스터 '선녀'(원하는 증표),
 *   교역 몬스터가 아닌 '문지기'가 있다. A가 교환하고 B가 지켜본다.
 * - SaveEngine은 FakeClock이라 영속은 오직 `shutdown()`이다. 저장 결과는 objects 컬렉션을 직접 읽어 본다.
 */

const ROOM = 300
/** 원하는 아이템 A·B·C와 보상 R, 임무 보상 Q의 템플릿 번호. */
const [NUM_A, NUM_B, NUM_C, NUM_R, NUM_Q] = [201, 202, 203, 301, 302]
const OBJ_A = 'trade-live-ginseng'
const OBJ_B = 'trade-live-fang'
const OBJ_C = 'trade-live-token'

interface Person {
  readonly id: string
  readonly name: string
  readonly cookie: string
  readonly accountId: string
}

function person(key: string, name: string): Person {
  const id = `trade-live-${key}`
  return { id, name, cookie: `${id}-cookie`, accountId: `${id}-account` }
}

const PA = person('a', '철수')
const PB = person('b', '영희')

const ACCOUNTS: readonly HarnessAccount[] = [PA, PB].map((p) => ({
  cookie: p.cookie,
  accountId: p.accountId,
  character: { characterId: p.id, name: p.name, class: 4, race: 1, level: 7 },
}))

const TEMPLATES = makeTemplateIndex([
  makeObjectTemplate({ objnum: NUM_A, name: '산삼', keys: ['산삼'] }),
  makeObjectTemplate({ objnum: NUM_B, name: '이빨', keys: ['이빨'] }),
  makeObjectTemplate({ objnum: NUM_C, name: '증표', keys: ['증표'] }),
  makeObjectTemplate({ objnum: NUM_R, name: '비약', keys: ['비약'], shotscur: 3, shotsmax: 3 }),
  makeObjectTemplate({ objnum: NUM_Q, name: '낙석비전', keys: ['비전'], questnum: 5 }),
])

function tradeRoom() {
  const flags = flagsHex(MTRADE)
  return makeRoom({
    roomId: ROOM,
    name: '약방',
    creatures: [
      makeCreature('mon-heo', '허준', {
        flags,
        carry: [NUM_A, NUM_B, 0, 0, 0, NUM_R, 0, 0, 0, 0],
      }),
      makeCreature('mon-fairy', '선녀', { flags, carry: [NUM_C, 0, 0, 0, 0, NUM_Q, 0, 0, 0, 0] }),
      makeCreature('mon-guard', '문지기', { carry: [NUM_C, 0, 0, 0, 0, NUM_R, 0, 0, 0, 0] }),
    ],
  })
}

let mongo: MongoTestDb
let repos: MongoRepos

beforeAll(async () => {
  mongo = await createMongoTestDb('muhan_trade_live_world_test')
  repos = await createMongoRepos(mongo.db, TEMPLATES, { warn: vi.fn() })
}, 60_000)

afterAll(async () => {
  await mongo.cleanup()
})

/** 진입한 한 사람 — 소켓과 프레임 리더. */
interface Joined {
  readonly client: WebSocket
  readonly s: EnteredSession
}

describe('교환 명령 → 본인·관찰자 이벤트·write-behind (실 소켓 · 실 Mongo)', () => {
  let savedEnv: NodeJS.ProcessEnv
  let apps: MongoSocketApp[]

  beforeEach(async () => {
    await Promise.all([
      mongo.db.collection('characters').deleteMany({}),
      mongo.db.collection('objects').deleteMany({}),
    ])
    for (const p of [PA, PB]) {
      await repos.characters.insert(
        makeCharacter({
          _id: p.id,
          name: p.name,
          accountId: p.accountId,
          currentRoom: ROOM,
          // A는 5번 임무를 이미 완료했다 — 선녀의 임무 보상 교환이 거부된다.
          ...(p === PA ? { completedQuests: [5] } : {}),
        }),
      )
    }
    for (const [_id, name] of [
      [OBJ_A, '산삼'],
      [OBJ_B, '이빨'],
      [OBJ_C, '증표'],
    ] as const) {
      await repos.objects.insert(
        makeObjectInstance({
          _id,
          name,
          keys: [name],
          shotscur: 100,
          shotsmax: 100,
          owner: { type: 'character', id: PA.id },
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

  /** 새 앱을 같은 Mongo 위에 띄운다. */
  async function startApp(): Promise<{ h: MongoSocketApp; url: string }> {
    const h = buildMongoSocketApp(
      repos,
      [tradeRoom()],
      ACCOUNTS,
      { warn: vi.fn(), error: vi.fn() },
      undefined,
      undefined,
      undefined,
      TEMPLATES,
    )
    apps.push(h)
    return { h, url: await listen(h) }
  }

  /** 한 사람이 새 소켓으로 진입한다(fresh 진입 단정). */
  async function join(url: string, p: Person): Promise<Joined> {
    const client = connect(url, p.cookie)
    const s = await enterWorld(client, p.id)
    expect(s.entered).toMatchObject({ type: 'session:entered', characterId: p.id })
    return { client, s }
  }

  function trade(j: Joined, target: string, trader: string): void {
    const command: ClientCommand = { type: 'item:trade', target, trader, id: `tr-${target}` }
    j.client.send(JSON.stringify(command))
  }

  function rejected(target: string, message: string): ServerEvent {
    return { type: 'error', code: 'rule_rejected', message, correlationId: `tr-${target}` }
  }

  /** objects 컬렉션 전체를 `_id` 순으로 읽는다. */
  function dbObjects(): Promise<ObjectInstance[]> {
    return mongo.db.collection<ObjectInstance>('objects').find().sort({ _id: 1 }).toArray()
  }

  it('T3.4 보상 교환 → 줄 것 없음 → 임무 보상 거부 → 교역 불가 → 저장·재접속', async () => {
    const seeded = await dbObjects()
    const { h, url } = await startApp()
    const a = await join(url, PA)
    const b = await join(url, PB)
    const liveIds = (): string[] | undefined =>
      h.liveRegistry.get(PA.id)?.inventory.map((o) => o._id)
    const observed = (itemName: string): ServerEvent => ({
      type: 'item:tradeObserved',
      actor: { characterId: PA.id, name: PA.name },
      traderName: '허준',
      itemName,
    })
    expect(snapshotIds(a.s.inventory).sort()).toEqual([OBJ_A, OBJ_B, OBJ_C].sort())

    // ① 산삼 → 비약. 본인 세 이벤트, B는 관찰 1건.
    trade(a, '산삼', '허준')
    expect(await nextOfType(a.s.reader, 'inventory:removed')).toEqual({
      type: 'inventory:removed',
      ids: [OBJ_A],
    })
    const added = await a.s.reader.next()
    if (added.type !== 'inventory:added') throw new Error(`inventory:added가 아니다: ${added.type}`)
    expect(added.item).toMatchObject({ name: '비약' })
    const rewardId = added.item.id
    expect(await a.s.reader.next()).toEqual({
      type: 'item:traded',
      traderName: '허준',
      itemName: '산삼',
      rewardName: '비약',
    })
    expect(await b.s.reader.next()).toEqual(observed('산삼'))

    // ② 이빨 — 짝 칸이 0이라 내놓기만 한다. B의 바로 다음 프레임이 이 관찰이므로 ①은 정확히 1건이었다.
    trade(a, '이빨', '허준')
    expect(await a.s.reader.next()).toEqual({ type: 'inventory:removed', ids: [OBJ_B] })
    expect(await a.s.reader.next()).toEqual({
      type: 'item:traded',
      traderName: '허준',
      itemName: '이빨',
      rewardName: null,
    })
    expect(await b.s.reader.next()).toEqual(observed('이빨'))
    const idsAfterTrades = liveIds()
    expect([...(idsAfterTrades ?? [])].sort()).toEqual([OBJ_C, rewardId].sort())

    // ③ 임무 보상 — 거부, 소지품 불변.
    trade(a, '증표', '선녀')
    expect(await a.s.reader.next()).toEqual(rejected('증표', TRADE_TEXT.questReward))
    expect(liveIds()).toEqual(idsAfterTrades)

    // ④ 교역 몬스터가 아님 — 거부, 소지품 불변.
    trade(a, '증표', '문지기')
    expect(await a.s.reader.next()).toEqual(rejected('증표', TRADE_TEXT.notTrader('문지기')))
    expect(liveIds()).toEqual(idsAfterTrades)
    // 거부는 관찰자에게 가지 않는다 — B의 다음 프레임이 B 자신의 거부 응답이다.
    trade(b, '증표', '없는이')
    expect(await b.s.reader.next()).toEqual(rejected('증표', TRADE_TEXT.notHere))

    // write-behind — flush 전에는 컬렉션이 그대로이고, 캐릭터 문서는 대기하지 않는다.
    expect(await dbObjects()).toEqual(seeded)
    expect(h.saveEngine.peekPending('characters', PA.id)).toBeUndefined()

    // ⑤ 연결 종료 뒤 저장 — 내놓은 둘은 없고, 비약은 A 소유, 증표는 그대로다.
    await closeAndWaitForRelease(h, a.client, PA.id, ROOM)
    await closeAndWaitForRelease(h, b.client, PB.id, ROOM)
    await h.saveEngine.shutdown()
    const stored = await dbObjects()
    expect(stored.map((o) => o._id).sort()).toEqual([OBJ_C, rewardId].sort())
    expect(stored.find((o) => o._id === rewardId)).toMatchObject({
      name: '비약',
      shotscur: 3,
      owner: { type: 'character', id: PA.id },
    })
    expect(stored.find((o) => o._id === OBJ_C)).toEqual(seeded.find((o) => o._id === OBJ_C))

    // 같은 Mongo 위의 새 앱(재시작) — 재접속 소지품이 종료 전과 순서까지 같다.
    const second = await startApp()
    const again = await join(second.url, PA)
    expect(snapshotIds(again.s.inventory)).toEqual(idsAfterTrades)
  })
})
