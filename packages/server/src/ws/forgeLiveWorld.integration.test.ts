import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest'
import {
  FORGE_TEXT,
  type Character,
  type ClientCommand,
  type ForgeVariant,
  type ObjectInstance,
} from 'shared'
import type { WebSocket } from 'ws'
import { resetConfigForTests } from '../config/env.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { OENCHA } from '../items/flags.js'
import { CLERIC, FIGHTER } from '../combat/constants.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { makeRoom } from '../world/roomFixtures.testutil.js'
import { F_ISSET } from '../world/hexFlags.js'
import {
  ANVIL_ROOM_ID,
  FORGE_ROOM_FLAGS,
  FORGE_TEMPLATES,
  makeCommand,
  openCommand,
  rejected,
} from './handlers/forge.testutil.js'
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
 * 제련·무기만들기 라이브 월드 통합 테스트(smithy-forge-commands 스펙 §3.3·§3.8, #345) — 실 소켓·실 Mongo 하네스
 * 위에서 프로덕션 조립 경로(`buildApp` → `buildGameCommandDeps` → `forge:open`·`forge:make`)를 관통한다.
 * 템플릿 900~904는 하네스 묶음 `objectTemplates`로 주입한다(`merchantLiveWorld.integration.test.ts` 선례).
 *
 * - 방 611(RFORGE, 안개도시 대장간)에 X(무사, 금화 충분)·Z(관찰자, 금화 0)·W(불제자)가 있다.
 * - 방 1042(RFORGE)에 A, 일반 방에 B가 있다 — 진입 게이트 문구를 본다.
 * - SaveEngine은 FakeClock이라 영속은 오직 `shutdown()`이다. 무기 문서와 금화 차감은 flush 뒤 Mongo에서 본다.
 */

const FORGE_ROOM = 611
const PLAIN_ROOM = 700
const START_GOLD = 10_000_000
/** 무기만들기 금강석(재료 3)·담금질 5 합계 — 3,000,000 + 5,000,000. */
const NEWFORGE_TOP_COST = 8_000_000

interface Person {
  readonly id: string
  readonly name: string
  readonly cookie: string
  readonly accountId: string
  readonly class: number
  readonly room: number
  readonly gold: number
}

function person(key: string, name: string, cls: number, room: number, gold: number): Person {
  const id = `forge-live-${key}`
  return { id, name, cookie: `${id}-cookie`, accountId: `${id}-account`, class: cls, room, gold }
}

const PX = person('x', '철수', FIGHTER, FORGE_ROOM, START_GOLD)
const PZ = person('z', '민수', FIGHTER, FORGE_ROOM, 0)
const PW = person('w', '영희', CLERIC, FORGE_ROOM, START_GOLD)
const PA = person('a', '갑돌', FIGHTER, ANVIL_ROOM_ID, START_GOLD)
const PB = person('b', '을순', FIGHTER, PLAIN_ROOM, START_GOLD)
const PEOPLE: readonly Person[] = [PX, PZ, PW, PA, PB]

const ACCOUNTS: readonly HarnessAccount[] = PEOPLE.map((p) => ({
  cookie: p.cookie,
  accountId: p.accountId,
  character: { characterId: p.id, name: p.name, class: p.class, race: 1, level: 7 },
}))

const TEMPLATES = makeTemplateIndex(FORGE_TEMPLATES)

let mongo: MongoTestDb
let repos: MongoRepos

beforeAll(async () => {
  mongo = await createMongoTestDb('muhan_forge_live_world_test')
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

describe('제련·무기만들기 → 본인·관찰자 이벤트·write-behind (실 소켓 · 실 Mongo)', () => {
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
          currentRoom: p.room,
          gold: p.gold,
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

  /** 대장간 두 곳과 일반 방을 둔 앱을 같은 Mongo 위에 띄운다. */
  async function startApp(): Promise<{ h: MongoSocketApp; url: string }> {
    const rooms = [
      makeRoom({ roomId: FORGE_ROOM, name: '대장간', flags: FORGE_ROOM_FLAGS }),
      makeRoom({ roomId: ANVIL_ROOM_ID, name: '대장간', flags: FORGE_ROOM_FLAGS }),
      makeRoom({ roomId: PLAIN_ROOM, name: '광장' }),
    ]
    const logger = { warn: vi.fn(), error: vi.fn() }
    const h = buildMongoSocketApp(
      repos,
      rooms,
      ACCOUNTS,
      logger,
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
    expect(s.room).toMatchObject({ type: 'world:room', roomId: p.room })
    return { client, s }
  }

  function send(client: WebSocket, command: ClientCommand): void {
    client.send(JSON.stringify(command))
  }

  /** 다음 error 프레임이 원문 규칙 거부인지 본다(상관 키는 헬퍼 명령의 `f1`). */
  async function expectRejected(j: Joined, message: string): Promise<void> {
    expect(await nextOfType(j.s.reader, 'error')).toEqual(rejected(message)[0])
  }

  /**
   * 거부 뒤 추가 프레임이 없음을 본다 — 탐침 명령을 보내 곧바로 다음 프레임이 그 응답이어야 한다
   * (`inventory:added`·`forge:made` 등이 끼어 있으면 실패한다).
   */
  async function expectNoMoreFrames(
    j: Joined,
    probe: ClientCommand,
    reply: unknown,
  ): Promise<void> {
    send(j.client, probe)
    expect(await j.s.reader.next()).toEqual(reply)
  }

  /** 라이브 금화·소지품이 시작값 그대로인지 본다. */
  function expectUntouched(h: MongoSocketApp, p: Person): void {
    const live = h.liveRegistry.get(p.id)
    expect(live?.character.gold).toBe(p.gold)
    expect(live?.inventory).toEqual([])
  }

  async function dbObject(id: string): Promise<ObjectInstance | null> {
    return mongo.db.collection<ObjectInstance>('objects').findOne({ _id: id })
  }

  async function dbCharacter(id: string): Promise<Character> {
    const doc = await mongo.db.collection<Character>('characters').findOne({ _id: id })
    if (doc === null) throw new Error(`캐릭터 문서가 없다: ${id}`)
    return doc
  }

  it('T4.3 무기만들기 — 쓰기 허락, 본인 3프레임·관찰자 통지, flush 뒤 무기 문서·금화 차감', async () => {
    const { h, url } = await startApp()
    const x = await join(url, PX)
    const z = await join(url, PZ)

    send(x.client, openCommand('newforge'))
    expect(await nextOfType(x.s.reader, 'forge:composing')).toEqual({
      type: 'forge:composing',
      variant: 'newforge',
      classBarred: false,
    })

    send(x.client, makeCommand({ variant: 'newforge', kind: 2, material: 3, temper: 5 }))
    const added = await nextOfType(x.s.reader, 'inventory:added')
    expect(added.item).toMatchObject({ name: '용검' })
    expect(await x.s.reader.next()).toMatchObject({
      type: 'character:stats',
      gold: START_GOLD - NEWFORGE_TOP_COST,
    })
    expect(await x.s.reader.next()).toEqual({ type: 'forge:made' })
    expect(await nextOfType(z.s.reader, 'forge:observed')).toEqual({
      type: 'forge:observed',
      actor: { characterId: PX.id, name: PX.name },
    })

    // write-behind — flush 전에는 Mongo에 새 무기 문서가 없다.
    expect(await dbObject(added.item.id)).toBeNull()
    await closeAndWaitForRelease(h, x.client, PX.id, FORGE_ROOM)
    await closeAndWaitForRelease(h, z.client, PZ.id, FORGE_ROOM)
    await h.saveEngine.shutdown()

    const weapon = await dbObject(added.item.id)
    expect(weapon).toMatchObject({
      name: '용검',
      ndice: 6,
      sdice: 5,
      pdice: 5,
      shotsmax: 500,
      shotscur: 500,
      owner: { type: 'character', id: PX.id },
    })
    expect(F_ISSET(String(weapon?.flags), OENCHA)).toBe(true)
    expect((await dbCharacter(PX.id)).gold).toBe(START_GOLD - NEWFORGE_TOP_COST)
    expect((await dbCharacter(PZ.id)).gold).toBe(0)
  })

  it('T4.3 거부 — 1042 무기만들기·일반 방·금화 부족·불제자 금강석은 원문 문구 1건뿐이고 금화·소지품이 그대로다', async () => {
    const { h, url } = await startApp()
    const a = await join(url, PA)
    const b = await join(url, PB)
    const z = await join(url, PZ)
    const w = await join(url, PW)

    const composing = (variant: ForgeVariant, classBarred: boolean) => ({
      type: 'forge:composing',
      variant,
      classBarred,
    })

    // 1042는 대장간이지만 무기만들기는 611만 된다 — 제련 쓰기 허락이 곧바로 다음 프레임이다.
    send(a.client, openCommand('newforge'))
    await expectRejected(a, FORGE_TEXT.cannotMakeHere)
    await expectNoMoreFrames(a, openCommand('forge'), composing('forge', false))

    // RFORGE가 없는 방 — 쓰기 허락(forge:open)과 확정(forge:make) 모두 대장간 아님.
    send(b.client, openCommand('forge'))
    await expectRejected(b, FORGE_TEXT.notForge)
    await expectNoMoreFrames(b, makeCommand(), rejected(FORGE_TEXT.notForge)[0])

    // 금화 0인 Z의 무기만들기 — 외상 문구.
    send(z.client, makeCommand({ variant: 'newforge' }))
    await expectRejected(z, FORGE_TEXT.noGold)
    await expectNoMoreFrames(z, openCommand('forge'), composing('forge', false))

    // 불제자 W의 제련 금강석 — 직업 문구(금화는 충분하다).
    send(w.client, makeCommand({ material: 3 }))
    await expectRejected(w, FORGE_TEXT.classBarred)
    await expectNoMoreFrames(w, openCommand('forge'), composing('forge', true))

    for (const p of [PA, PB, PZ, PW]) expectUntouched(h, p)
  })
})
