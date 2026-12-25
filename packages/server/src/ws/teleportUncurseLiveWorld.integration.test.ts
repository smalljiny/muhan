import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest'
import type { WebSocket } from 'ws'
import { SPELL_NO, bonusOf, type Character, type ClientCommand, type ServerEvent } from 'shared'
import { CLERIC } from '../combat/constants.js'
import { resetConfigForTests } from '../config/env.js'
import { makeObjectInstance, makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { ARMOR, BODY } from '../items/taxonomy.js'
import { spellFailChance } from '../magic/spellFail.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { F_ISSET, OCURSE } from '../world/hexFlags.js'
import { flagsHex, makeRoom, roomFlags } from '../world/roomFixtures.testutil.js'
import { RNOTEL } from '../world/roomFlags.js'
import { teleportCandidates } from '../world/teleport.js'
import { castCommand, knownSpells, nameOf } from './castFixtures.testutil.js'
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
 * 축지법·저주해소 라이브 월드 통합 테스트(recall-and-uncurse-spells 스펙 §3.10 "실소켓 통합 1개") — 실 소켓·실 Mongo
 * 하네스(`mongoSocketHarness.testutil`) 위에서 프로덕션 조립 경로로 두 주문을 시전한다.
 *
 * SaveEngine은 FakeClock이라 주기 flush가 돌지 않는다 — 영속은 오직 `shutdown()`이다.
 *
 * 굴림은 대체하지 않고 결과가 하나뿐인 조건을 심는다.
 * - spell_fail: CLERIC 50레벨은 성공률이 100 이상이라 `rng(1,100)`이 무엇이든 성공한다.
 * - 목적지: 출발 방이 RNOTEL이라 후보가 도착 방 하나이고 `rng(1,1)`은 늘 1이다.
 * - 저항: 대상에게 보마진이 없어 판정이 굴림 없이 통과한다.
 */

const SOURCE_ROOM = 300
const DESTINATION_ROOM = 301
const DESTINATION_NAME = '외딴 들판'
const LEVEL = 50
const START_MP = 50

const CASTER = 'teleport-live-caster'
const CASTER_NAME = '무한도사'
const MOVED = 'teleport-live-moved'
const MOVED_NAME = '무한나그네'

const ARMOR_ID = 'uncurse-live-armor'
const ARMOR_NAME = '가죽갑옷'
const BODY_SLOT = 0
const CURSED_REMOVE_MESSAGE = '이쿠! 그것이 몸에서 떨어지지 않습니다! 저주받은 물건 같군요.'

const cookieOf = (id: string): string => `${id}-cookie`
const accountOf = (id: string): string => `${id}-account`

const ACCOUNTS: readonly HarnessAccount[] = [
  { id: CASTER, name: CASTER_NAME },
  { id: MOVED, name: MOVED_NAME },
].map(({ id, name }) => ({
  cookie: cookieOf(id),
  accountId: accountOf(id),
  character: { characterId: id, name, class: CLERIC, race: 1, level: LEVEL },
}))

/** 출발 방에 있는 CLERIC 50레벨 캐릭터 문서. */
function seed(id: string, name: string, overrides: Partial<Character> = {}): Character {
  return makeCharacter({
    _id: id,
    name,
    accountId: accountOf(id),
    currentRoom: SOURCE_ROOM,
    class: CLERIC,
    level: LEVEL,
    ...overrides,
  })
}

const CASTER_SEED = seed(CASTER, CASTER_NAME, {
  mpCurrent: START_MP,
  spells: knownSpells(SPELL_NO.STELEP, SPELL_NO.SREMOV),
})

let mongo: MongoTestDb
let repos: MongoRepos

beforeAll(async () => {
  mongo = await createMongoTestDb('muhan_teleport_uncurse_live_world_test')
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

describe('축지법·저주해소 → write-behind 저장 (실 소켓 · 실 Mongo)', () => {
  let savedEnv: NodeJS.ProcessEnv
  let apps: MongoSocketApp[]

  beforeEach(async () => {
    await Promise.all([
      mongo.db.collection('characters').deleteMany({}),
      mongo.db.collection('objects').deleteMany({}),
    ])
    await repos.characters.insert(CASTER_SEED)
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

  /** 같은 Mongo 위에 새 앱(= 재시작)을 띄운다. 공간이동 후보는 도착 방 하나뿐이다. */
  async function startApp(): Promise<{ h: MongoSocketApp; url: string }> {
    const rooms = [
      makeRoom({ roomId: SOURCE_ROOM, name: '수련장', flags: roomFlags(RNOTEL) }),
      makeRoom({ roomId: DESTINATION_ROOM, name: DESTINATION_NAME }),
    ]
    const h = buildMongoSocketApp(repos, rooms, ACCOUNTS, { warn: vi.fn(), error: vi.fn() })
    apps.push(h)
    return { h, url: await listen(h) }
  }

  async function join(url: string, id: string): Promise<Joined> {
    const client = connect(url, cookieOf(id))
    const s = await enterWorld(client, id)
    expect(s.entered).toMatchObject({ type: 'session:entered', characterId: id })
    return { client, s }
  }

  function send(person: Joined, command: ClientCommand): void {
    person.client.send(JSON.stringify(command))
  }

  /** 갑옷 벗기를 보내고 벗기 결과(성공 또는 거부)까지의 프레임을 순서대로 모은다. */
  async function removeArmor(person: Joined): Promise<readonly ServerEvent[]> {
    send(person, { type: 'item:remove', objectId: ARMOR_ID })
    const frames: ServerEvent[] = []
    for (;;) {
      const frame = await person.s.reader.next()
      frames.push(frame)
      if (frame.type === 'item:unequipped' || frame.type === 'error') return frames
    }
  }

  it('A가 B에게 축지법을 걸면 B가 도착 방 화면을 받고 저장된 currentRoom이 도착 방이다', async () => {
    await repos.characters.insert(seed(MOVED, MOVED_NAME))
    const { h, url } = await startApp()
    // 굴림 전제 — 실패할 수 없는 성공률, 하나뿐인 후보.
    expect(spellFailChance(CLERIC, LEVEL, bonusOf(CASTER_SEED.stats[3]))).toBeGreaterThanOrEqual(
      100,
    )
    expect(teleportCandidates(h.worldGraph.values(), LEVEL).map((room) => room.roomId)).toEqual([
      DESTINATION_ROOM,
    ])
    // B가 나중에 들어와 B의 리더에 A의 진입 프레임이 끼지 않는다.
    const caster = await join(url, CASTER)
    const moved = await join(url, MOVED)

    send(caster, castCommand(nameOf(SPELL_NO.STELEP), { target: MOVED_NAME }))

    await expect(nextOfType(moved.s.reader, 'world:room')).resolves.toMatchObject({
      roomId: DESTINATION_ROOM,
      name: DESTINATION_NAME,
    })
    expect(await nextOfType(caster.s.reader, 'magic:cast')).toMatchObject({
      outcome: 'restored',
      target: { kind: 'player', name: MOVED_NAME },
      effect: { kind: 'teleport', resisted: false },
    })
    expect(h.worldGraph.get(DESTINATION_ROOM)?.occupants.has(MOVED)).toBe(true)

    // 접속을 끊기 전에 비운다 — 위치 저장이 종료 처리가 아니라 이동의 저장 표시에서 온다.
    expect((await repos.characters.findById(MOVED))?.currentRoom).toBe(SOURCE_ROOM)
    await h.saveEngine.shutdown()
    expect((await repos.characters.findById(MOVED))?.currentRoom).toBe(DESTINATION_ROOM)
    expect((await repos.characters.findById(CASTER))?.currentRoom).toBe(SOURCE_ROOM)
  })

  it('저주받은 착용품은 저주해소 뒤에 벗겨지고, 다시 접속해도 저주가 풀려 있다', async () => {
    await repos.objects.insert(
      makeObjectInstance({
        _id: ARMOR_ID,
        name: ARMOR_NAME,
        keys: [ARMOR_NAME],
        owner: { type: 'character', id: CASTER },
        type: ARMOR,
        wearflag: BODY,
        armor: 2,
        shotscur: 10,
        shotsmax: 10,
        equipped: true,
        slot: BODY_SLOT,
        flags: flagsHex(OCURSE),
      }),
    )
    const first = await startApp()
    const before = await join(first.url, CASTER)

    const refused = await removeArmor(before)
    expect(refused).toMatchObject([
      { type: 'error', code: 'rule_rejected', message: CURSED_REMOVE_MESSAGE },
    ])

    send(before, castCommand(nameOf(SPELL_NO.SREMOV)))

    expect(await before.s.reader.next()).toMatchObject({
      type: 'magic:cast',
      outcome: 'restored',
      effect: { kind: 'uncurse' },
    })
    expect(await before.s.reader.next()).toMatchObject({ type: 'character:stats' })
    // 벗기도 같은 문서를 저장 표시하므로, 벗기 전에 저주해소가 스스로 저장 대기에 올렸는지 본다.
    const pending = first.h.saveEngine.peekPending('objects', ARMOR_ID)
    expect(pending).toMatchObject({ equipped: true, flags: flagsHex() })

    const removed = await removeArmor(before)
    expect(removed).toMatchObject([
      { type: 'inventory:updated', items: [{ id: ARMOR_ID, equipped: false }] },
      { type: 'item:unequipped', items: [ARMOR_NAME] },
    ])

    await closeAndWaitForRelease(first.h, before.client, CASTER, SOURCE_ROOM)
    await first.h.saveEngine.shutdown()

    const second = await startApp()
    const after = await join(second.url, CASTER)
    expect(after.s.inventory).toMatchObject({
      type: 'inventory:snapshot',
      items: [{ id: ARMOR_ID, equipped: false, slot: null }],
    })
    const saved = await repos.objects.findById(ARMOR_ID)
    expect(saved).toMatchObject({ equipped: false, slot: null })
    expect(F_ISSET(saved?.flags ?? flagsHex(OCURSE), OCURSE)).toBe(false)

    // 다시 입어도 저주에 묶이지 않는다.
    send(after, { type: 'item:wear', objectId: ARMOR_ID })
    expect(await nextOfType(after.s.reader, 'item:equipped')).toMatchObject({ items: [ARMOR_NAME] })
    expect((await removeArmor(after)).at(-1)).toEqual({
      type: 'item:unequipped',
      items: [ARMOR_NAME],
    })
  })
})
