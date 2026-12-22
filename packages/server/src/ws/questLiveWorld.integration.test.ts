import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest'
import {
  TRADE_TEXT,
  type Character,
  type ClientCommand,
  type ObjectInstance,
  type ServerEvent,
  type TalkEntry,
} from 'shared'
import type { WebSocket } from 'ws'
import { resetConfigForTests } from '../config/env.js'
import {
  makeObjectInstance,
  makeObjectTemplate,
  makeTemplateIndex,
} from '../items/objectFixtures.testutil.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { MTALKS, MTRADE } from '../world/hexFlags.js'
import {
  flagsHex,
  makeCreature,
  makeItem,
  makeRoom,
  NO_FLAGS,
} from '../world/roomFixtures.testutil.js'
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
 * 임무 완료 라이브 월드 통합 테스트(quest-completion-rewards 스펙 §3.9 "실소켓 통합", #396) — 교환·대화·줍기로
 * 완료한 임무가 저장과 재접속을 거쳐도 남아 같은 보상이 다시 나오지 않는지 실 소켓·실 Mongo로 확인한다.
 *
 * - 방에 임무 보상 몬스터 '선녀'(증표 → 3번), 임무 물건을 주는 '포졸'(1번), 바닥의 임무 물건 '봉인서'(2번)가 있다.
 *   3번부터 완료하므로 정보 화면의 진행 수는 0에서 3으로 뛴다.
 * - 재접속 뒤 다시 교환해 볼 수 있게 A는 증표를 둘 지닌다.
 * - 하네스에 말뭉치를 넣을 자리가 없어 `loadTalkCorpus`만 합성 말뭉치로 바꾼다(`talkLiveWorld` 관례).
 * - SaveEngine은 FakeClock이라 영속은 오직 `shutdown()`이다.
 */

const ROOM = 300
/** 교환 재료, 교환 보상(3번), 대화 선물(1번)의 템플릿 번호. */
const [NUM_TOKEN, NUM_REWARD, NUM_GIFT] = [201, 301, 302]
const TOKENS = ['quest-live-token-1', 'quest-live-token-2'] as const

vi.mock('../talk/talkCorpus.js', async (importOriginal) => {
  const gift: TalkEntry = {
    key: '비급',
    response: '받게나.',
    action: { kind: 'give', objectId: 302 },
  }
  return {
    ...(await importOriginal<typeof import('../talk/talkCorpus.js')>()),
    loadTalkCorpus: () => new Map([['포졸-57', [gift]]]),
  }
})

const PLAYER = {
  id: 'quest-live-a',
  name: '철수',
  cookie: 'quest-live-a-cookie',
  accountId: 'quest-live-a-account',
}

const ACCOUNTS: readonly HarnessAccount[] = [
  {
    cookie: PLAYER.cookie,
    accountId: PLAYER.accountId,
    character: { characterId: PLAYER.id, name: PLAYER.name, class: 4, race: 1, level: 7 },
  },
]

const TEMPLATES = makeTemplateIndex([
  makeObjectTemplate({ objnum: NUM_TOKEN, name: '증표', keys: ['증표'], weight: 1 }),
  makeObjectTemplate({ objnum: NUM_REWARD, name: '비전', keys: ['비전'], weight: 1, questnum: 3 }),
  makeObjectTemplate({ objnum: NUM_GIFT, name: '비급', keys: ['비급'], weight: 1, questnum: 1 }),
])

/** 원본 `quest_exp`의 1·2·3번 값과, 각각을 9로 나눈 몫의 합(13 + 55 + 111). */
const [EXP_TALK, EXP_GET, EXP_TRADE] = [120, 500, 1000]
const TOTAL_SHARE = 179

function questRoom() {
  return makeRoom({
    roomId: ROOM,
    name: '선녀탕',
    creatures: [
      makeCreature('mon-fairy', '선녀', {
        flags: flagsHex(MTRADE),
        carry: [NUM_TOKEN, 0, 0, 0, 0, NUM_REWARD, 0, 0, 0, 0],
      }),
      makeCreature('mon-guard', '포졸', { level: 57, flags: flagsHex(MTALKS) }),
    ],
    items: [makeItem('i-seal', '봉인서', NO_FLAGS, [], { type: 5, weight: 1, questnum: 2 })],
  })
}

let mongo: MongoTestDb
let repos: MongoRepos

beforeAll(async () => {
  mongo = await createMongoTestDb('muhan_quest_live_world_test')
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

const send = (j: Joined, command: ClientCommand): void => j.client.send(JSON.stringify(command))

const tradeToken = (j: Joined): void =>
  send(j, { type: 'item:trade', target: '증표', trader: '선녀', id: 'tr' })

/** 다음 프레임 `count`개를 순서대로 읽는다. */
async function take(j: Joined, count: number): Promise<ServerEvent[]> {
  const events: ServerEvent[] = []
  while (events.length < count) events.push(await j.s.reader.next())
  return events
}

/** 정보 명령이 알려 주는 임무 진행 수. 바로 다음 프레임이라 앞 명령이 남긴 여분 프레임도 여기서 드러난다. */
async function questProgressOf(j: Joined): Promise<number> {
  send(j, { type: 'info:query', action: 'info' })
  const event = await j.s.reader.next()
  if (event.type !== 'info:result' || event.action !== 'info') {
    throw new Error(`정보 결과가 아니다: ${event.type}`)
  }
  return event.questProgress
}

const completed = (source: 'trade' | 'talk' | 'get', experience: number): ServerEvent => ({
  type: 'quest:completed',
  source,
  experience,
})

describe('임무 완료 → 저장 → 재접속 (실 소켓 · 실 Mongo)', () => {
  let savedEnv: NodeJS.ProcessEnv
  let apps: MongoSocketApp[]

  beforeEach(async () => {
    await Promise.all([
      mongo.db.collection('characters').deleteMany({}),
      mongo.db.collection('objects').deleteMany({}),
    ])
    await repos.characters.insert(
      makeCharacter({
        _id: PLAYER.id,
        name: PLAYER.name,
        accountId: PLAYER.accountId,
        currentRoom: ROOM,
      }),
    )
    for (const _id of TOKENS) {
      await repos.objects.insert(
        makeObjectInstance({
          _id,
          objnum: NUM_TOKEN,
          name: '증표',
          keys: ['증표'],
          weight: 1,
          // 남은 횟수가 최대치의 1할 이하면 교역 몬스터가 받지 않는다.
          shotscur: 100,
          shotsmax: 100,
          owner: { type: 'character', id: PLAYER.id },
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

  /** 새 앱을 같은 Mongo 위에 띄우고 A로 진입한다(fresh 진입 단정). */
  async function startAndJoin(): Promise<{ h: MongoSocketApp; a: Joined }> {
    const h = buildMongoSocketApp(
      repos,
      [questRoom()],
      ACCOUNTS,
      { warn: vi.fn(), error: vi.fn() },
      undefined,
      undefined,
      undefined,
      TEMPLATES,
    )
    apps.push(h)
    const client = connect(await listen(h), PLAYER.cookie)
    const s = await enterWorld(client, PLAYER.id)
    expect(s.entered).toMatchObject({ type: 'session:entered', characterId: PLAYER.id })
    return { h, a: { client, s } }
  }

  /** 연결을 끊고 해제를 기다린 뒤 대기 중인 저장을 모두 내보낸다. */
  async function leaveAndSave(h: MongoSocketApp, a: Joined): Promise<void> {
    await closeAndWaitForRelease(h, a.client, PLAYER.id, ROOM)
    await h.saveEngine.shutdown()
  }

  const storedCharacter = (): Promise<Character | null> =>
    mongo.db.collection<Character>('characters').findOne({ _id: PLAYER.id })

  const storedObjects = (): Promise<ObjectInstance[]> =>
    mongo.db.collection<ObjectInstance>('objects').find().sort({ _id: 1 }).toArray()

  it('교환·대화·줍기 완료가 저장되고, 재접속 뒤 같은 번호의 교환은 거부된다', async () => {
    const { h, a } = await startAndJoin()
    expect(snapshotIds(a.s.inventory).sort()).toEqual([...TOKENS])

    // ① 교환 — 3번 완료. 1·2번이 비어 진행 수는 아직 0이다.
    tradeToken(a)
    const removed = await nextOfType(a.s.reader, 'inventory:removed')
    expect(removed.ids).toHaveLength(1)
    expect(await take(a, 4)).toMatchObject([
      { type: 'inventory:added', item: { name: '비전' } },
      { type: 'item:traded', traderName: '선녀', itemName: '증표', rewardName: '비전' },
      completed('trade', EXP_TRADE),
      { type: 'character:stats', experience: EXP_TRADE },
    ])
    expect(await questProgressOf(a)).toBe(0)

    // ② 대화 — 1번 완료.
    send(a, { type: 'talk:ask', target: '포졸', keyword: '비급' })
    expect(await take(a, 4)).toMatchObject([
      { type: 'inventory:added', item: { name: '비급' } },
      { type: 'talk:replied', action: { kind: 'given', itemName: '비급' } },
      completed('talk', EXP_TALK),
      { type: 'character:stats', experience: EXP_TRADE + EXP_TALK },
    ])
    expect(await questProgressOf(a)).toBe(1)

    // ③ 줍기 — 2번 완료. 1~3번이 이어져 진행 수가 3이다.
    send(a, { type: 'item:get', target: '봉인서' })
    const total = EXP_TRADE + EXP_TALK + EXP_GET
    expect(await take(a, 5)).toMatchObject([
      { type: 'item:got' },
      { type: 'inventory:added', item: { name: '봉인서' } },
      completed('get', EXP_GET),
      { type: 'character:stats', experience: total },
      { type: 'world:room' },
    ])
    expect(await questProgressOf(a)).toBe(3)

    // ④ 저장 — flush 전에는 문서가 그대로이고, 종료 뒤 완료 기록·경험치·영역이 문서에 남는다.
    expect((await storedCharacter())?.completedQuests).toBeUndefined()
    // 연결 해제도 캐릭터를 저장하므로, 완료가 스스로 저장 대기를 걸었는지는 끊기 전에 본다.
    expect(h.saveEngine.peekPending('characters', PLAYER.id)).toMatchObject({
      completedQuests: [1, 2, 3],
      experience: total,
    })
    await leaveAndSave(h, a)
    expect(await storedCharacter()).toMatchObject({
      completedQuests: [1, 2, 3],
      experience: total,
      realm: [TOTAL_SHARE, TOTAL_SHARE, TOTAL_SHARE, TOTAL_SHARE],
    })
    const saved = await storedObjects()
    expect(saved.map(({ name }) => name).sort()).toEqual(['봉인서', '비급', '비전', '증표'])
    expect(saved.map(({ _id }) => _id)).not.toContain(removed.ids[0])

    // ⑤ 같은 Mongo 위의 새 앱(재시작) — 남은 증표로 다시 교환해도 거부되고 증표가 남는다.
    const second = await startAndJoin()
    const ids = snapshotIds(second.a.s.inventory)
    expect([...ids].sort()).toEqual(saved.map(({ _id }) => _id).sort())
    expect(second.a.s.stats).toMatchObject({ type: 'character:stats', experience: total })
    expect(await questProgressOf(second.a)).toBe(3)
    tradeToken(second.a)
    expect(await second.a.s.reader.next()).toEqual({
      type: 'error',
      code: 'rule_rejected',
      message: TRADE_TEXT.questReward,
      correlationId: 'tr',
    })
    expect(second.h.liveRegistry.get(PLAYER.id)?.inventory.map(({ _id }) => _id)).toEqual(ids)

    // ⑥ 거부는 저장에도 남지 않는다 — 다시 끊고 저장해도 물건과 기록이 그대로다.
    await leaveAndSave(second.h, second.a)
    expect(await storedObjects()).toEqual(saved)
    expect(await storedCharacter()).toMatchObject({ completedQuests: [1, 2, 3], experience: total })
  })
})
