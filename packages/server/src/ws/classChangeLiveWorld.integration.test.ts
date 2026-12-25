import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest'
import { CLASS_CHANGE_TEXT, type Character, type ClientCommand, type RoomNode } from 'shared'
import type { WebSocket } from 'ws'
import { resetConfigForTests } from '../config/env.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { BARBARIAN, FIGHTER } from '../combat/constants.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { loadWorldGraph } from '../world/worldGraph.js'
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
 * 직업전환 라이브 월드 통합 테스트(class-change-command 스펙 §3.10 "실소켓 통합", #346) — 실 소켓·실 Mongo
 * 하네스 위에서 프로덕션 조립 경로(`buildApp` → `buildGameCommandDeps` → `progress:classChangeOpen`·
 * `progress:classChange`)로 명령을 보낸다. 핸들러 deps를 손으로 조립하지 않는다.
 *
 * - 방은 실데이터(`data/world/rooms.json`)의 국술관(1015, 직업 2 수련장)·검무관(1017, 직업 4 수련장)을 앱마다
 *   새로 읽어 싣는다(occupants가 앱 사이에 섞이지 않게).
 * - 서버는 대화 상태가 없다 — 열기 없이 보낸 확정(조작 프레임)도 같은 게이트를 타고, 열기 뒤 확정을 보내지 않으면
 *   (composer 취소) 아무것도 바뀌지 않는다.
 * - SaveEngine은 FakeClock이라 영속은 오직 `shutdown()`이다. 저장 문서는 flush 뒤 Mongo에서 본다.
 */

const GUKSUL_ROOM = 1015
const GEOMMU_ROOM = 1017

interface Person {
  readonly id: string
  readonly name: string
  readonly cookie: string
  readonly accountId: string
}

function person(key: string, name: string): Person {
  const id = `class-change-live-${key}`
  return { id, name, cookie: `${id}-cookie`, accountId: `${id}-account` }
}

const PA = person('a', '철수')
const PB = person('b', '민수')
const PEOPLE: readonly Person[] = [PA, PB]

const ACCOUNTS: readonly HarnessAccount[] = PEOPLE.map((p) => ({
  cookie: p.cookie,
  accountId: p.accountId,
  character: { characterId: p.id, name: p.name, class: FIGHTER, race: 1, level: 37 },
}))

/** 전환 전 A — 검사(4)·레벨 37·경험치 100,000(전환 문턱 정확히). */
const BEFORE = { class: FIGHTER, level: 37, experience: 100000 } as const

/** 실데이터 방을 새로 읽는다. */
function realRooms(): RoomNode[] {
  const graph = loadWorldGraph()
  return [GUKSUL_ROOM, GEOMMU_ROOM].map((roomId) => {
    const room = graph.get(roomId)
    if (room === undefined) throw new Error(`실데이터 방 ${roomId}이 없다`)
    return room
  })
}

let mongo: MongoTestDb
let repos: MongoRepos

beforeAll(async () => {
  mongo = await createMongoTestDb('muhan_class_change_live_world_test')
  repos = await createMongoRepos(mongo.db, makeTemplateIndex([]), { warn: vi.fn() })
}, 60_000)

afterAll(async () => {
  await mongo.cleanup()
})

interface Joined {
  readonly id: string
  readonly client: WebSocket
  readonly s: EnteredSession
}

describe('직업전환 → 본인 응답·관찰자 무통지·라이브 반영·write-behind (실 소켓 · 실 Mongo)', () => {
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

  /** 사람을 방에 심는다 — A는 `overrides`를 얹고, B는 평범한 검사다. */
  async function seed(people: readonly Person[], room: number, overrides: Partial<Character> = {}) {
    for (const p of people) {
      await repos.characters.insert(
        makeCharacter({
          _id: p.id,
          name: p.name,
          accountId: p.accountId,
          class: FIGHTER,
          currentRoom: room,
          ...(p === PA ? { ...BEFORE, ...overrides } : {}),
        }),
      )
    }
  }

  async function startApp(): Promise<{ h: MongoSocketApp; url: string }> {
    const h = buildMongoSocketApp(repos, realRooms(), ACCOUNTS, { warn: vi.fn(), error: vi.fn() })
    apps.push(h)
    return { h, url: await listen(h) }
  }

  async function join(url: string, p: Person): Promise<Joined> {
    const client = connect(url, p.cookie)
    const s = await enterWorld(client, p.id)
    expect(s.entered).toMatchObject({ type: 'session:entered', characterId: p.id })
    return { id: p.id, client, s }
  }

  function send(client: WebSocket, command: ClientCommand): void {
    client.send(JSON.stringify(command))
  }

  /** 소켓들을 닫고 엔트리 해제를 기다린 뒤 dirty를 flush한다. */
  async function closeAndFlush(
    h: MongoSocketApp,
    joined: readonly Joined[],
    room: number,
  ): Promise<void> {
    await Promise.all(joined.map((j) => closeAndWaitForRelease(h, j.client, j.id, room)))
    await h.saveEngine.shutdown()
  }

  async function savedA(): Promise<Pick<Character, 'class' | 'level' | 'experience'>> {
    const doc = await mongo.db.collection<Character>('characters').findOne({ _id: PA.id })
    if (doc === null) throw new Error('A 저장 문서가 없다')
    return { class: doc.class, level: doc.level, experience: doc.experience }
  }

  it('① 국술관 확정 — 본인 응답 순서·관찰자 무통지·라이브 반영, flush 뒤 저장, 재접속 스탯', async () => {
    await seed(PEOPLE, GUKSUL_ROOM)
    const { h, url } = await startApp()
    const a = await join(url, PA)
    const b = await join(url, PB)

    send(a.client, { type: 'progress:classChangeOpen', id: 'cco1' })
    // B 입장 통지를 건너뛰고 열기 응답을 본다.
    expect(await nextOfType(a.s.reader, 'progress:classChangeComposing')).toEqual({
      type: 'progress:classChangeComposing',
    })

    send(a.client, { type: 'progress:classChange', id: 'cc1' })
    expect(await a.s.reader.next()).toEqual({ type: 'progress:classChanged' })
    expect(await a.s.reader.next()).toMatchObject({
      type: 'character:stats',
      level: 1,
      experience: 0,
    })
    expect(h.liveRegistry.get(PA.id)?.character).toMatchObject({
      class: BARBARIAN,
      level: 1,
      experience: 0,
    })

    // 관찰자 B — 열기·확정 어느 쪽도 통지하지 않는다. 자기 확인 명령의 응답이 첫 프레임이다.
    send(b.client, { type: 'debug:echo', text: '확인', id: 'e1' })
    expect(await b.s.reader.next()).toEqual({
      type: 'debug:echo:result',
      text: '확인',
      correlationId: 'e1',
    })

    // 라이브 반영 — 같은 세션 연마는 이제 권법가(2) 수련장이라 직업 불일치가 아니라 경험 부족이다.
    send(a.client, { type: 'progress:train', id: 't1' })
    const trained = await nextOfType(a.s.reader, 'error')
    expect(trained).toEqual({
      type: 'error',
      code: 'rule_rejected',
      message: '경험이 부족합니다',
      correlationId: 't1',
    })

    await closeAndFlush(h, [a, b], GUKSUL_ROOM)
    expect(await savedA()).toEqual({ class: BARBARIAN, level: 1, experience: 0 })

    // 같은 Mongo 위의 새 앱(재시작) — 진입 스탯이 저장 값과 같다.
    const second = await startApp()
    const reA = await join(second.url, PA)
    expect(reA.s.stats).toMatchObject({ type: 'character:stats', level: 1, experience: 0 })
    expect(second.h.liveRegistry.get(PA.id)?.character.class).toBe(BARBARIAN)
  })

  it('② 검무관(같은 직업 수련장) 열기 — 원문 거부, flush 뒤 저장 문서 불변', async () => {
    await seed([PA], GEOMMU_ROOM)
    const { h, url } = await startApp()
    const a = await join(url, PA)

    send(a.client, { type: 'progress:classChangeOpen', id: 'cco2' })
    // 혼자 입장한 방이라 앞선 통지가 없다 — 첫 프레임이 거부 error 하나다.
    expect(await a.s.reader.next()).toEqual({
      type: 'error',
      code: 'rule_rejected',
      message: CLASS_CHANGE_TEXT.sameClass,
      correlationId: 'cco2',
    })

    await closeAndFlush(h, [a], GEOMMU_ROOM)
    expect(await savedA()).toEqual(BEFORE)
  })

  it('③ 열기 없이 보낸 확정(조작 프레임)도 게이트를 탄다 — 경험치 99,999는 C6 원문, 저장 문서 불변', async () => {
    await seed([PA], GUKSUL_ROOM, { experience: 99999 })
    const { h, url } = await startApp()
    const a = await join(url, PA)

    send(a.client, { type: 'progress:classChange', id: 'cc3' })
    expect(await nextOfType(a.s.reader, 'error')).toEqual({
      type: 'error',
      code: 'rule_rejected',
      message: CLASS_CHANGE_TEXT.insufficientExp,
      correlationId: 'cc3',
    })
    expect(h.liveRegistry.get(PA.id)?.character).toMatchObject({ ...BEFORE, experience: 99999 })

    await closeAndFlush(h, [a], GUKSUL_ROOM)
    expect(await savedA()).toEqual({ ...BEFORE, experience: 99999 })
  })

  it('④ 취소(확정 없음) — 열기 뒤 다른 명령은 정상 처리되고 flush 뒤 저장 문서 불변', async () => {
    await seed([PA], GUKSUL_ROOM)
    const { h, url } = await startApp()
    const a = await join(url, PA)

    send(a.client, { type: 'progress:classChangeOpen', id: 'cco4' })
    expect(await nextOfType(a.s.reader, 'progress:classChangeComposing')).toEqual({
      type: 'progress:classChangeComposing',
    })

    // composer가 확인 줄을 `예`로 받지 않으면 확정을 보내지 않는다 — 서버는 기다리는 대화가 없다.
    send(a.client, { type: 'debug:echo', text: '다음 명령', id: 'e4' })
    expect(await a.s.reader.next()).toEqual({
      type: 'debug:echo:result',
      text: '다음 명령',
      correlationId: 'e4',
    })
    expect(h.liveRegistry.get(PA.id)?.character).toMatchObject(BEFORE)

    await closeAndFlush(h, [a], GUKSUL_ROOM)
    expect(await savedA()).toEqual(BEFORE)
  })
})
