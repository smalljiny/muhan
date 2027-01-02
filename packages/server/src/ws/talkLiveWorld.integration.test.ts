import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest'
import {
  TALK_TEXT,
  type ClientCommand,
  type ObjectInstance,
  type ServerEvent,
  type TalkEntry,
  type TalkObservedEvent,
  type TalkRepliedEvent,
} from 'shared'
import type { WebSocket } from 'ws'
import { resetConfigForTests } from '../config/env.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { makeObjectTemplate, makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { MTALKS, MTLKAG } from '../world/hexFlags.js'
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
  snapshotIds,
  type EnteredSession,
  type HarnessAccount,
  type MongoRepos,
  type MongoSocketApp,
} from './mongoSocketHarness.testutil.js'

/**
 * 대화 라이브 월드 통합 테스트(monster-keyword-talk 스펙 §3.11 "실소켓 통합") — 실 소켓·실 Mongo 하네스 위에서
 * 프로덕션 조립 경로(`buildApp` → `buildGameCommandDeps` → `talk:ask`)를 관통한다.
 *
 * - 하네스에 말뭉치를 넣을 자리가 없어 파일을 읽는 `loadTalkCorpus`만 합성 말뭉치로 바꾼다. 실자원 적재는
 *   `talkDeps.test.ts`와 `talk/talk.realData.test.ts`가 본다.
 * - 방에 대화 몬스터 '포졸', 키워드를 모르는 '행인', 말을 걸면 적대하는 '도깨비'가 있다. A가 말을 걸고 B가 지켜본다.
 * - SaveEngine은 FakeClock이라 영속은 오직 `shutdown()`이다. 저장 결과는 objects 컬렉션을 직접 읽어 본다.
 */

const ROOM = 300
/** 정상 주기 아이템 R과 임무 아이템 Q의 템플릿 번호. */
const [NUM_R, NUM_Q] = [301, 302]

vi.mock('../talk/talkCorpus.js', async (importOriginal) => {
  const entry = (key: string, action: TalkEntry['action']): TalkEntry => ({
    key,
    response: `${key} 응답`,
    action,
  })
  const entries = [
    entry('안녕', null),
    entry('덤벼', { kind: 'attack' }),
    entry('사랑', { kind: 'social', verb: '뽀뽀', targetPlayer: true }),
    entry('열쇠', { kind: 'give', objectId: 301 }),
    entry('비급', { kind: 'give', objectId: 302 }),
    entry('치료', { kind: 'cast', spell: '회복' }),
  ]
  return {
    ...(await importOriginal<typeof import('../talk/talkCorpus.js')>()),
    loadTalkCorpus: () => new Map([['포졸-57', entries]]),
  }
})

interface Person {
  readonly id: string
  readonly name: string
  readonly cookie: string
  readonly accountId: string
}

function person(key: string, name: string): Person {
  const id = `talk-live-${key}`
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
  makeObjectTemplate({ objnum: NUM_R, name: '열쇠', keys: ['열쇠'], weight: 1 }),
  makeObjectTemplate({ objnum: NUM_Q, name: '비급', keys: ['비급'], weight: 1, questnum: 5 }),
])

function talkRoom() {
  return makeRoom({
    roomId: ROOM,
    name: '포도청',
    creatures: [
      makeCreature('mon-guard', '포졸', {
        level: 57,
        flags: flagsHex(MTALKS),
        talk: '순찰 중이오.',
      }),
      makeCreature('mon-walker', '행인', { talk: '바쁘오.' }),
      makeCreature('mon-goblin', '도깨비', { flags: flagsHex(MTLKAG), talk: '' }),
    ],
  })
}

let mongo: MongoTestDb
let repos: MongoRepos

beforeAll(async () => {
  mongo = await createMongoTestDb('muhan_talk_live_world_test')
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

function replied(
  creatureName: string,
  reply: TalkRepliedEvent['reply'],
  action?: TalkRepliedEvent['action'],
): ServerEvent {
  const event = { type: 'talk:replied' as const, creatureName, reply }
  return action === undefined ? event : { ...event, action }
}

function observed(
  creatureName: string,
  keyword: string | null,
  reply: TalkObservedEvent['reply'],
  action?: TalkObservedEvent['action'],
): ServerEvent {
  const event = {
    type: 'talk:observed' as const,
    actor: { characterId: PA.id, name: PA.name },
    creatureName,
    keyword,
    reply,
  }
  return action === undefined ? event : { ...event, action }
}

const said = (text: string) => ({ kind: 'said' as const, text })

describe('대화 명령 → 본인·관찰자 이벤트·write-behind (실 소켓 · 실 Mongo)', () => {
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
          // A는 5번 임무를 이미 완료했다 — 포졸의 임무 물건 주기가 거부된다.
          ...(p === PA ? { completedQuests: [5] } : {}),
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
      [talkRoom()],
      ACCOUNTS,
      { warn: vi.fn(), error: vi.fn() },
      { objectTemplates: TEMPLATES },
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

  function ask(j: Joined, target: string, keyword?: string): void {
    const base = { type: 'talk:ask' as const, target, id: 'tk' }
    const command: ClientCommand = keyword === undefined ? base : { ...base, keyword }
    j.client.send(JSON.stringify(command))
  }

  it('기본 대화 → 키워드 → 공격 → 사회 행동 → 주기 → 임무 거부 → 주문 → 적대 → 저장·재접속', async () => {
    const { h, url } = await startApp()
    const a = await join(url, PA)
    const b = await join(url, PB)
    const enemiesOf = (name: string): readonly string[] | undefined =>
      h.worldGraph.get(ROOM)?.creatures.find((c) => c.name === name)?.enemies
    const liveIds = (): string[] | undefined =>
      h.liveRegistry.get(PA.id)?.inventory.map((o) => o._id)
    /** A의 다음 프레임이 `mine`이고 B의 다음 프레임이 `theirs`다 — 앞 단계가 남긴 여분 프레임도 여기서 드러난다. */
    const expectNext = async (mine: ServerEvent, theirs: ServerEvent): Promise<void> => {
      expect(await a.s.reader.next()).toEqual(mine)
      expect(await b.s.reader.next()).toEqual(theirs)
    }

    // B의 입장 통지 둘(점유자 변화·접속 알림)을 A의 프레임에서 걷어 낸다.
    expect(await a.s.reader.next()).toMatchObject({ type: 'world:presence' })
    expect(await a.s.reader.next()).toMatchObject({ type: 'chat:notice' })

    // ① 기본 대화.
    ask(a, '포졸')
    const base = said('순찰 중이오.')
    await expectNext(replied('포졸', base), observed('포졸', null, base))
    // MTALKS가 없는 몬스터는 키워드를 줘도 기본 대화다.
    ask(a, '행인', '안녕')
    await expectNext(replied('행인', said('바쁘오.')), observed('행인', null, said('바쁘오.')))

    // ② 키워드 응답과 모르는 키워드.
    ask(a, '포졸', '안녕')
    const hello = said('안녕 응답')
    await expectNext(replied('포졸', hello), observed('포졸', '안녕', hello))
    ask(a, '포졸', '모름')
    const shrug = { kind: 'shrug' } as const
    await expectNext(replied('포졸', shrug), observed('포졸', '모름', shrug))
    expect(enemiesOf('포졸')).toEqual([])

    // ③ 공격 — 적 목록에 A만 들어간다.
    ask(a, '포졸', '덤벼')
    const attack = { kind: 'attack' } as const
    const fight = said('덤벼 응답')
    await expectNext(replied('포졸', fight, attack), observed('포졸', '덤벼', fight, attack))
    expect(await a.s.reader.next()).toEqual({
      type: 'combat:state',
      fighting: true,
      opponentIds: ['mon-guard'],
    })
    expect(enemiesOf('포졸')).toEqual([PA.id])

    // ④ 사회 행동 — A가 대상이다.
    ask(a, '포졸', '사랑')
    const love = said('사랑 응답')
    await expectNext(
      replied('포졸', love, { kind: 'social', verb: '뽀뽀', perspective: 'target' }),
      observed('포졸', '사랑', love, { kind: 'social', verb: '뽀뽀', targeted: true }),
    )

    // ⑤ 주기 — 본인 두 이벤트, B는 관찰 1건.
    ask(a, '포졸', '열쇠')
    const added = await a.s.reader.next()
    if (added.type !== 'inventory:added') throw new Error(`inventory:added가 아니다: ${added.type}`)
    expect(added).toMatchObject({ item: { name: '열쇠' }, index: 0 })
    const itemId = added.item.id
    const given = { kind: 'given', itemName: '열쇠' } as const
    const key = said('열쇠 응답')
    await expectNext(replied('포졸', key, given), observed('포졸', '열쇠', key, given))
    expect(liveIds()).toEqual([itemId])

    // ⑥ 임무 아이템 — 본인만 거부를 보고 소지품은 그대로다.
    ask(a, '포졸', '비급')
    const quest = said('비급 응답')
    await expectNext(
      replied('포졸', quest, { kind: 'giveRefused', reason: 'questItem' }),
      observed('포졸', '비급', quest),
    )
    expect(liveIds()).toEqual([itemId])

    // ⑦ 주문 행동 — 적대 플레이어에게 비공격 주문은 거부한다.
    ask(a, '포졸', '치료')
    const cure = said('치료 응답')
    await expectNext(replied('포졸', cure, { kind: 'castRefused' }), observed('포졸', '치료', cure))

    // ⑧ 문구 없는 적대 몬스터.
    ask(a, '도깨비')
    const stare = { kind: 'stare' } as const
    await expectNext(replied('도깨비', stare), observed('도깨비', null, stare))
    expect(enemiesOf('도깨비')).toEqual([PA.id])

    // 없는 몬스터 — 거부는 본인에게만 간다.
    ask(b, '없는이')
    expect(await b.s.reader.next()).toEqual({
      type: 'error',
      code: 'rule_rejected',
      message: TALK_TEXT.notHere,
      correlationId: 'tk',
    })

    // write-behind — flush 전에는 컬렉션이 비어 있고, 캐릭터 문서는 대기하지 않는다.
    const objects = mongo.db.collection<ObjectInstance>('objects')
    expect(await objects.countDocuments()).toBe(0)
    expect(h.saveEngine.peekPending('characters', PA.id)).toBeUndefined()

    // ⑨ 연결 종료 뒤 저장 — 받은 열쇠 하나가 A 소유로 남는다.
    await closeAndWaitForRelease(h, a.client, PA.id, ROOM)
    await closeAndWaitForRelease(h, b.client, PB.id, ROOM)
    await h.saveEngine.shutdown()
    const stored = await objects.find().toArray()
    expect(stored).toMatchObject([
      { _id: itemId, name: '열쇠', owner: { type: 'character', id: PA.id } },
    ])

    // 같은 Mongo 위의 새 앱(재시작) — 재접속 소지품에 열쇠가 있다.
    const second = await startApp()
    const again = await join(second.url, PA)
    expect(snapshotIds(again.s.inventory)).toEqual([itemId])
  })
})
