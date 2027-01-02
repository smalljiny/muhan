import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest'
import type { Character, ClientCommand } from 'shared'
import type { WebSocket } from 'ws'
import { resetConfigForTests } from '../config/env.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { FIGHTER } from '../combat/constants.js'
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
  type EnteredSession,
  type HarnessAccount,
  type MongoRepos,
  type MongoSocketApp,
} from './mongoSocketHarness.testutil.js'

/**
 * 칭호·묘사 라이브 월드 통합 테스트(title-description-commands 스펙 §3.10 "실소켓 통합", #346) — 실 소켓·실 Mongo
 * 하네스 위에서 프로덕션 조립 경로(`buildApp` → `buildGameCommandDeps` → `deps.titleDescription`)로 명령을 보낸다.
 *
 * - 프레임이 오지 않음은 고정 대기로 보지 않는다. 다음 명령을 보내고 `reader.next()`로 읽은 **바로 다음** 프레임이
 *   그 명령의 결과인지 본다 — 사이에 다른 프레임이 끼면 실패한다.
 * - SaveEngine은 FakeClock이라 영속은 오직 `shutdown()`이다. 저장 문서는 flush 뒤 Mongo에서 보고, 재접속은 같은
 *   Mongo 위의 새 앱(재시작)으로 한다.
 */

const ROOM = 1001
const TITLE = '{빨무한}검객'
const DESCRIPTION = '웃으며 '

interface Person {
  readonly id: string
  readonly name: string
  readonly cookie: string
  readonly accountId: string
}

function person(key: string, name: string): Person {
  const id = `title-live-${key}`
  return { id, name, cookie: `${id}-cookie`, accountId: `${id}-account` }
}

const PA = person('a', '철수')
const PB = person('b', '민수')

const ACCOUNTS: readonly HarnessAccount[] = [PA, PB].map((p) => ({
  cookie: p.cookie,
  accountId: p.accountId,
  character: { characterId: p.id, name: p.name, class: FIGHTER, race: 1, level: 7 },
}))

let mongo: MongoTestDb
let repos: MongoRepos

beforeAll(async () => {
  mongo = await createMongoTestDb('muhan_title_description_live_world_test')
  repos = await createMongoRepos(mongo.db, makeTemplateIndex([]), { warn: vi.fn() })
}, 60_000)

afterAll(async () => {
  await mongo.cleanup()
})

interface Joined {
  readonly person: Person
  readonly client: WebSocket
  readonly s: EnteredSession
}

describe('칭호·묘사 → 본인 응답·다른 사람 조회·write-behind (실 소켓 · 실 Mongo)', () => {
  let savedEnv: NodeJS.ProcessEnv
  let apps: MongoSocketApp[]

  beforeEach(async () => {
    await Promise.all([
      mongo.db.collection('characters').deleteMany({}),
      mongo.db.collection('objects').deleteMany({}),
    ])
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

  /** 사람을 같은 방에 심는다. */
  async function seed(p: Person, overrides: Partial<Character> = {}): Promise<void> {
    await repos.characters.insert(
      makeCharacter({
        _id: p.id,
        name: p.name,
        accountId: p.accountId,
        class: FIGHTER,
        level: 7,
        currentRoom: ROOM,
        ...overrides,
      }),
    )
  }

  async function startApp(): Promise<{ h: MongoSocketApp; url: string }> {
    const rooms = [makeRoom({ roomId: ROOM, name: '광장' })]
    const h = buildMongoSocketApp(repos, rooms, ACCOUNTS, { warn: vi.fn(), error: vi.fn() })
    apps.push(h)
    return { h, url: await listen(h) }
  }

  async function join(url: string, p: Person): Promise<Joined> {
    const client = connect(url, p.cookie)
    const s = await enterWorld(client, p.id)
    expect(s.entered).toMatchObject({ type: 'session:entered', characterId: p.id })
    return { person: p, client, s }
  }

  function send(j: Joined, command: ClientCommand): void {
    j.client.send(JSON.stringify(command))
  }

  /** 소켓을 닫고 엔트리 해제를 기다린 뒤 flush하고 A의 저장 문서를 읽는다. */
  async function closeAndSave(h: MongoSocketApp, joined: readonly Joined[]) {
    await Promise.all(joined.map((j) => closeAndWaitForRelease(h, j.client, j.person.id, ROOM)))
    await h.saveEngine.shutdown()
    return mongo.db.collection<Character>('characters').findOne({ _id: PA.id })
  }

  it('①~④ 설정한 칭호·묘사가 다른 사람 조회와 본인 건강에 실리고, 저장·재접속 뒤에도 남는다', async () => {
    await seed(PA)
    await seed(PB)
    const { h, url } = await startApp()
    const a = await join(url, PA)
    const b = await join(url, PB)

    // ① 설정 — 결과는 본인에게 온다. 앞선 B의 입장 통지는 건너뛴다.
    send(a, { type: 'character:setTitle', title: TITLE, id: 't1' })
    expect(await nextOfType(a.s.reader, 'character:title')).toEqual({
      type: 'character:title',
      change: 'set',
      name: PA.name,
      class: FIGHTER,
      level: 7,
      title: TITLE,
    })
    expect(await a.s.reader.next()).toMatchObject({
      type: 'character:stats',
      name: PA.name,
      title: TITLE,
    })
    send(a, { type: 'character:setDescription', description: '웃으며', id: 't2' })
    expect(await a.s.reader.next()).toEqual({
      type: 'character:described',
      description: DESCRIPTION,
    })

    // ② B의 사용자검색·봐. B의 첫 프레임이 자기 조회 결과다 — A의 설정은 방에 통지되지 않았다.
    send(b, { type: 'info:query', action: 'whois', target: PA.name, id: 'q1' })
    expect(await b.s.reader.next()).toMatchObject({
      type: 'info:result',
      action: 'whois',
      name: PA.name,
      title: TITLE,
    })
    send(b, { type: 'info:query', action: 'look', target: PA.name, id: 'q2' })
    expect(await b.s.reader.next()).toMatchObject({
      type: 'info:result',
      action: 'look',
      kind: 'creature',
      description: DESCRIPTION,
    })

    // ③ B의 조회가 A에게 보낸 프레임은 기존 봐 통지(command2.c:239) 1건뿐이다 — 사용자검색도 칭호·묘사도 통지를
    // 더하지 않는다. 바로 다음 프레임이 A의 건강 결과다.
    expect(await a.s.reader.next()).toEqual({
      type: 'info:observed',
      actor: PB.name,
      mirror: false,
      target: PA.name,
    })
    send(a, { type: 'info:query', action: 'health', id: 'q3' })
    expect(await a.s.reader.next()).toMatchObject({
      type: 'info:result',
      action: 'health',
      title: TITLE,
      description: DESCRIPTION,
    })

    // ④ 저장 문서와 재접속 뒤의 상시 스탯·칭호 보기.
    expect(await closeAndSave(h, [a, b])).toMatchObject({
      title: TITLE,
      description: DESCRIPTION,
      schemaVersion: 8,
    })
    const second = await startApp()
    const again = await join(second.url, PA)
    expect(again.s.stats).toMatchObject({ type: 'character:stats', name: PA.name, title: TITLE })
    send(again, { type: 'character:showTitle', id: 't3' })
    expect(await again.s.reader.next()).toMatchObject({
      type: 'character:title',
      change: 'current',
      title: TITLE,
    })
  })

  it('⑤ 칭호를 지우면 cleared와 칭호 없는 stats가 오고, 다시 지우면 원문으로 거부한다', async () => {
    await seed(PA, { title: TITLE })
    const { url } = await startApp()
    const a = await join(url, PA)

    send(a, { type: 'character:clearTitle', id: 'c1' })
    expect(await a.s.reader.next()).toMatchObject({
      type: 'character:title',
      change: 'cleared',
      title: null,
    })
    expect(await a.s.reader.next()).toMatchObject({ type: 'character:stats', title: null })

    send(a, { type: 'character:clearTitle', id: 'c2' })
    expect(await a.s.reader.next()).toEqual({
      type: 'error',
      code: 'rule_rejected',
      message: '칭호가 설정되어 있지 않습니다.',
      correlationId: 'c2',
    })
  })

  it('⑥ 빈 묘사는 저장된 묘사를 빈 문자열로 지운다', async () => {
    await seed(PA, { description: DESCRIPTION })
    const { h, url } = await startApp()
    const a = await join(url, PA)

    send(a, { type: 'character:setDescription', description: '', id: 'd1' })
    expect(await a.s.reader.next()).toEqual({ type: 'character:described', description: '' })
    // 연결 종료도 문서를 마킹하므로 닫기 전에 명령이 직접 마킹했는지 본다.
    expect(h.saveEngine.peekPending('characters', PA.id)).toMatchObject({ description: '' })

    const saved = await closeAndSave(h, [a])
    expect(saved?.description).toBe('')
  })
})
