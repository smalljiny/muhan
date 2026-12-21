import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest'
import {
  RENAME_REMEMBER_TEXT,
  type ClientCommand,
  type ItemInstance,
  type ObjectInstance,
} from 'shared'
import type { WebSocket } from 'ws'
import { resetConfigForTests } from '../config/env.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { makeObjectInstance, makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { loadObjectTemplates } from '../items/objectTemplate.js'
import { OCNAME, ONAMED } from '../items/renameRemember.js'
import { FIGHTER } from '../combat/constants.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { makeRoom } from '../world/roomFixtures.testutil.js'
import { loadWorldGraph } from '../world/worldGraph.js'
import { F_ISSET } from '../world/hexFlags.js'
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
 * 명명·기억 라이브 월드 통합 테스트(item-rename-stone-memory 스펙 §3.10 "실소켓 통합", #346) — 실 소켓·실 Mongo
 * 하네스 위에서 같은 방 두 사람(A 행위자·B 관찰자)이 프로덕션 조립 경로(`buildApp` → `buildGameCommandDeps` →
 * `item:rename`·`item:remember`)로 명령을 주고받는다.
 *
 * - 시딩 물건은 실템플릿 599(칵테일, OCNAME)·640(빈 초인의 돌)의 필드를 그대로 싣는다.
 * - 방 3630은 실데이터와 같은 번호·이름(`갈림길`)의 픽스처 방이다. 기억한 돌의 저장 문서를 실데이터 사물함의
 *   기억된 돌(value 3630)과 대조한다(계획 "스펙과 다르게 판단한 점" 4).
 * - SaveEngine은 FakeClock이라 영속은 오직 `shutdown()`이다. 저장 문서는 flush 뒤 Mongo에서 본다.
 */

const CROSSROAD_ROOM = 3630
const PLAZA_ROOM = 1001
const OTHER_ROOM = 3631
const COCKTAIL_OBJNUM = 599
const STONE_OBJNUM = 640
const COCKTAIL_ID = '650000000000000000000c01'
const STONE_ID = '650000000000000000000c02'

const TEMPLATES = loadObjectTemplates()
const ROOMS = [
  makeRoom({ roomId: CROSSROAD_ROOM, name: '갈림길' }),
  makeRoom({ roomId: PLAZA_ROOM, name: '광장' }),
  makeRoom({ roomId: OTHER_ROOM, name: '다른 방' }),
]

interface Person {
  readonly id: string
  readonly name: string
  readonly cookie: string
  readonly accountId: string
}

function person(key: string, name: string): Person {
  const id = `rename-live-${key}`
  return { id, name, cookie: `${id}-cookie`, accountId: `${id}-account` }
}

const PA = person('a', '철수')
const PB = person('b', '민수')
const PEOPLE: readonly Person[] = [PA, PB]

const ACCOUNTS: readonly HarnessAccount[] = PEOPLE.map((p) => ({
  cookie: p.cookie,
  accountId: p.accountId,
  character: { characterId: p.id, name: p.name, class: FIGHTER, race: 1, level: 7 },
}))

/** 실데이터 방 바닥 물건을 내용물까지 재귀로 펼친다. */
function flatten(items: readonly ItemInstance[]): ItemInstance[] {
  return items.flatMap((item) => [item, ...flatten(item.contains)])
}

/** 실데이터에서 방 3630을 기억한 돌(사물함). */
function realRememberedStone(): ItemInstance {
  const graph = loadWorldGraph()
  const stone = [...graph.values()]
    .flatMap((room) => flatten(room.items))
    .find((item) => item.keys[0] === '초인' && item.value === CROSSROAD_ROOM)
  if (stone === undefined) throw new Error('실데이터에 방 3630을 기억한 돌이 없다')
  expect(graph.get(CROSSROAD_ROOM)?.name).toBe('갈림길')
  return stone
}

let mongo: MongoTestDb
let repos: MongoRepos

beforeAll(async () => {
  mongo = await createMongoTestDb('muhan_rename_remember_live_world_test')
  repos = await createMongoRepos(mongo.db, makeTemplateIndex([]), { warn: vi.fn() })
}, 60_000)

afterAll(async () => {
  await mongo.cleanup()
})

interface Joined {
  readonly client: WebSocket
  readonly s: EnteredSession
}

describe('명명·기억 → 본인·관찰자 이벤트·write-behind (실 소켓 · 실 Mongo)', () => {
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

  /** 두 사람을 같은 방에 심는다. */
  async function seedPeople(room: number): Promise<void> {
    for (const p of PEOPLE) {
      await repos.characters.insert(
        makeCharacter({
          _id: p.id,
          name: p.name,
          accountId: p.accountId,
          class: FIGHTER,
          currentRoom: room,
        }),
      )
    }
  }

  /** A 소유 물건 한 건을 실템플릿 필드로 심는다. */
  async function seedFromTemplate(objnum: number, _id: string): Promise<void> {
    const template = TEMPLATES.get(objnum)
    if (template === undefined) throw new Error(`템플릿이 없다: ${objnum}`)
    const { objnum: _objnum, keys, ...fields } = template
    await repos.objects.insert(
      makeObjectInstance({
        ...fields,
        keys: [...keys],
        _id,
        objnum,
        owner: { type: 'character', id: PA.id },
      }),
    )
  }

  async function startApp(): Promise<{ h: MongoSocketApp; url: string }> {
    const h = buildMongoSocketApp(repos, ROOMS, ACCOUNTS, { warn: vi.fn(), error: vi.fn() })
    apps.push(h)
    return { h, url: await listen(h) }
  }

  async function join(url: string, p: Person): Promise<Joined> {
    const client = connect(url, p.cookie)
    const s = await enterWorld(client, p.id)
    expect(s.entered).toMatchObject({ type: 'session:entered', characterId: p.id })
    return { client, s }
  }

  async function joinBoth(): Promise<{ h: MongoSocketApp; url: string; a: Joined; b: Joined }> {
    const { h, url } = await startApp()
    const a = await join(url, PA)
    const b = await join(url, PB)
    return { h, url, a, b }
  }

  function send(client: WebSocket, command: ClientCommand): void {
    client.send(JSON.stringify(command))
  }

  /** 두 소켓을 닫고 엔트리 해제를 기다린 뒤 dirty를 flush한다. */
  async function closeBothAndFlush(h: MongoSocketApp, joined: readonly Joined[], room: number) {
    // joined는 PEOPLE 순서(A, B)다 — 두 소켓의 해제를 함께 기다린다.
    await Promise.all(
      joined.map((j, i) => closeAndWaitForRelease(h, j.client, PEOPLE[i]?.id ?? '', room)),
    )
    await h.saveEngine.shutdown()
  }

  async function dbObject(id: string): Promise<ObjectInstance | null> {
    return mongo.db.collection<ObjectInstance>('objects').findOne({ _id: id })
  }

  it('① 칵테일 명명 — 본인 2프레임·관찰자 통지, flush 뒤 이름·비트, 재접속 스냅샷', async () => {
    await seedPeople(CROSSROAD_ROOM)
    await seedFromTemplate(COCKTAIL_OBJNUM, COCKTAIL_ID)
    expect(F_ISSET(TEMPLATES.get(COCKTAIL_OBJNUM)?.flags ?? '', OCNAME)).toBe(true)
    const { h, a, b } = await joinBoth()

    send(a.client, { type: 'item:rename', target: '칵테일', name: '축배', id: 'rn1' })

    expect(await nextOfType(a.s.reader, 'inventory:updated')).toMatchObject({
      items: [{ id: COCKTAIL_ID, name: '축배' }],
    })
    expect(await a.s.reader.next()).toEqual({ type: 'item:renamed' })
    expect(await nextOfType(b.s.reader, 'item:renameObserved')).toEqual({
      type: 'item:renameObserved',
      actor: { characterId: PA.id, name: PA.name },
    })

    await closeBothAndFlush(h, [a, b], CROSSROAD_ROOM)
    const saved = await dbObject(COCKTAIL_ID)
    expect(saved?.name).toBe('축배')
    expect(F_ISSET(saved?.flags ?? '', OCNAME)).toBe(false)
    expect(F_ISSET(saved?.flags ?? '', ONAMED)).toBe(true)

    // 같은 Mongo 위의 새 앱(재시작) — A의 진입 스냅샷에 바뀐 이름이 있다.
    const second = await startApp()
    const reA = await join(second.url, PA)
    expect(reA.s.inventory).toMatchObject({
      type: 'inventory:snapshot',
      items: [{ id: COCKTAIL_ID, name: '축배' }],
    })
  })

  it('② 빈 돌 기억 — 관찰자 통지, 저장 문서가 실데이터 기억된 돌과 같고 마셔로 방 3630에 간다', async () => {
    await seedPeople(CROSSROAD_ROOM)
    await seedFromTemplate(STONE_OBJNUM, STONE_ID)
    const { h, a, b } = await joinBoth()

    send(a.client, { type: 'item:remember', target: '돌', id: 'mm1' })

    expect(await nextOfType(a.s.reader, 'inventory:updated')).toMatchObject({
      items: [{ id: STONE_ID }],
    })
    expect(await a.s.reader.next()).toEqual({ type: 'item:remembered' })
    expect(await nextOfType(b.s.reader, 'item:rememberObserved')).toEqual({
      type: 'item:rememberObserved',
      actor: { characterId: PA.id, name: PA.name },
    })

    await closeBothAndFlush(h, [a, b], CROSSROAD_ROOM)
    const saved = await dbObject(STONE_ID)
    const real = realRememberedStone()
    expect(saved).toMatchObject({
      value: real.value,
      description: real.description,
      keys: real.keys,
    })

    // A를 다른 방으로 옮겨 다시 띄운 뒤 기억한 돌(이제 `초인`으로 지목)을 마신다.
    await mongo.db
      .collection('characters')
      .updateOne({ _id: PA.id as never }, { $set: { currentRoom: OTHER_ROOM } })
    const second = await startApp()
    const reA = await join(second.url, PA)
    expect(reA.s.room).toMatchObject({ type: 'world:room', roomId: OTHER_ROOM })

    send(reA.client, { type: 'item:drink', target: '초인', id: 'dr1' })
    expect(await nextOfType(reA.s.reader, 'world:room')).toMatchObject({ roomId: CROSSROAD_ROOM })
  })

  it('③ 광장에서 빈 돌 기억 — 원문 거부, flush 뒤 저장 문서 value 1001 그대로', async () => {
    await seedPeople(PLAZA_ROOM)
    await seedFromTemplate(STONE_OBJNUM, STONE_ID)
    const { h, a, b } = await joinBoth()

    send(a.client, { type: 'item:remember', target: '돌', id: 'mm2' })
    expect(await nextOfType(a.s.reader, 'error')).toEqual({
      type: 'error',
      code: 'rule_rejected',
      message: RENAME_REMEMBER_TEXT.plazaBarred,
      correlationId: 'mm2',
    })
    expect(RENAME_REMEMBER_TEXT.plazaBarred).toBe('광장에선 기억을 시킬 수 없습니다.')

    await closeBothAndFlush(h, [a, b], PLAZA_ROOM)
    const saved = await dbObject(STONE_ID)
    const blank = TEMPLATES.get(STONE_OBJNUM)
    expect(saved).toMatchObject({
      name: blank?.name,
      value: PLAZA_ROOM,
      description: blank?.description,
      keys: ['초인', '돌'],
    })
  })
})
