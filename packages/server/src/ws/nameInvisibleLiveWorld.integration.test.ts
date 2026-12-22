import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest'
import { RENAME_REMEMBER_TEXT, type ClientCommand, type ObjectInstance } from 'shared'
import type { WebSocket } from 'ws'
import { resetConfigForTests } from '../config/env.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { makeObjectInstance, makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { loadObjectTemplates } from '../items/objectTemplate.js'
import { OCNAME } from '../items/renameRemember.js'
import { FIGHTER } from '../combat/constants.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { makeRoom } from '../world/roomFixtures.testutil.js'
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
 * 보이지 않는 문자 라이브 월드 통합 테스트(name-invisible-char-hardening 스펙 §3.10 "실소켓 통합") — 실 소켓·
 * 실 Mongo 위에서 보이지 않는 문자만 있는 채팅 본문이 다른 사람에게 가지 않고, 공백만 있는 물건 이름이
 * 와이어에서 막히는지 본다. SaveEngine은 FakeClock이라 저장 문서는 `shutdown()` flush 뒤 Mongo에서 본다.
 */

const ROOM = 3630
const COCKTAIL_OBJNUM = 599
const COCKTAIL_ID = '650000000000000000000d01'

const PA = { id: 'invisible-live-a', name: '철수' }
const PB = { id: 'invisible-live-b', name: '민수' }
const PEOPLE = [PA, PB]
type Person = (typeof PEOPLE)[number]

const cookieOf = (p: Person) => `${p.id}-cookie`
const accountIdOf = (p: Person) => `${p.id}-account`

const ACCOUNTS: readonly HarnessAccount[] = PEOPLE.map((p) => ({
  cookie: cookieOf(p),
  accountId: accountIdOf(p),
  character: { characterId: p.id, name: p.name, class: FIGHTER, race: 1, level: 7 },
}))

interface Joined {
  readonly client: WebSocket
  readonly s: EnteredSession
}

let mongo: MongoTestDb
let repos: MongoRepos

beforeAll(async () => {
  mongo = await createMongoTestDb('muhan_name_invisible_live_world_test')
  repos = await createMongoRepos(mongo.db, makeTemplateIndex([]), { warn: vi.fn() })
}, 60_000)

afterAll(async () => {
  await mongo.cleanup()
})

describe('보이지 않는 문자 — 채팅 본문·물건 이름 (실 소켓 · 실 Mongo)', () => {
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
    for (const p of PEOPLE) {
      await repos.characters.insert(
        makeCharacter({
          _id: p.id,
          name: p.name,
          accountId: accountIdOf(p),
          class: FIGHTER,
          currentRoom: ROOM,
        }),
      )
    }
  })

  afterEach(async () => {
    await closeApps(apps)
    process.env = savedEnv
    resetConfigForTests()
    vi.clearAllMocks()
  })

  /** A 소유 칵테일(실템플릿 599, 명명 가능)을 심고 처음 이름을 돌려준다. */
  async function seedCocktail(): Promise<string> {
    const template = loadObjectTemplates().get(COCKTAIL_OBJNUM)
    if (template === undefined) throw new Error(`템플릿이 없다: ${COCKTAIL_OBJNUM}`)
    expect(F_ISSET(template.flags, OCNAME)).toBe(true)
    const { objnum, keys, ...fields } = template
    await repos.objects.insert(
      makeObjectInstance({
        ...fields,
        keys: [...keys],
        _id: COCKTAIL_ID,
        objnum,
        owner: { type: 'character', id: PA.id },
      }),
    )
    return template.name
  }

  async function join(url: string, p: Person): Promise<Joined> {
    const client = connect(url, cookieOf(p))
    const s = await enterWorld(client, p.id)
    expect(s.entered).toMatchObject({ type: 'session:entered', characterId: p.id })
    return { client, s }
  }

  /** 두 사람을 같은 방에 접속시킨다. */
  async function joinBoth(): Promise<{ h: MongoSocketApp; a: Joined; b: Joined }> {
    const rooms = [makeRoom({ roomId: ROOM, name: '갈림길' })]
    const h = buildMongoSocketApp(repos, rooms, ACCOUNTS, { warn: vi.fn(), error: vi.fn() })
    apps.push(h)
    const url = await listen(h)
    const a = await join(url, PA)
    const b = await join(url, PB)
    return { h, a, b }
  }

  function send(client: WebSocket, command: ClientCommand): void {
    client.send(JSON.stringify(command))
  }

  it('① 보이지 않는 문자만 있는 발화는 전달되지 않고 B는 다음 발화부터 받는다', async () => {
    const { a, b } = await joinBoth()

    send(a.client, { type: 'chat:message', channel: 'say', text: '\u2800\uFE0F' })
    send(a.client, { type: 'chat:message', channel: 'say', text: '안녕' })

    expect(await nextOfType(b.s.reader, 'chat:said')).toMatchObject({
      speakerName: PA.name,
      text: '안녕',
    })
  })

  it('② 공백 이름 프레임은 bad_payload, 빈 이름은 응답 없음 — 저장 이름은 그대로다', async () => {
    const originalName = await seedCocktail()
    const { h, a, b } = await joinBoth()

    send(a.client, { type: 'item:rename', target: '칵테일', name: ' ', id: 'blank' })
    send(a.client, { type: 'item:rename', target: '칵테일', name: '', id: 'empty' })
    // 빈 이름에 응답이 없음을 시간 대기 없이 보려고, 응답이 정해진 명령을 뒤에 붙인다.
    send(a.client, { type: 'item:remember', target: '없는물건', id: 'after' })

    expect(await nextOfType(a.s.reader, 'error')).toMatchObject({
      code: 'bad_payload',
      correlationId: 'blank',
    })
    expect(await a.s.reader.next()).toEqual({
      type: 'error',
      code: 'rule_rejected',
      message: RENAME_REMEMBER_TEXT.noSuchObject,
      correlationId: 'after',
    })

    await Promise.all([
      closeAndWaitForRelease(h, a.client, PA.id, ROOM),
      closeAndWaitForRelease(h, b.client, PB.id, ROOM),
    ])
    await h.saveEngine.shutdown()
    const saved = await mongo.db.collection<ObjectInstance>('objects').findOne({ _id: COCKTAIL_ID })
    expect(saved?.name).toBe(originalName)
  })
})
