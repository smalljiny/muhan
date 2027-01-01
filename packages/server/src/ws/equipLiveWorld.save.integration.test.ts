import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest'
import type { WebSocket } from 'ws'
import type { ItemInstance, ServerEvent } from 'shared'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { resetConfigForTests } from '../config/env.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { makeItem, makeRoom, NO_FLAGS } from '../world/roomFixtures.testutil.js'
import { makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { ARMOR, BODY, SHARP, WIELD } from '../items/taxonomy.js'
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
 * 착용 → 저장 → 재로그인 통합 테스트(#201 Story 11 T11.5, 스펙 §3.5 T-L2·T-L4) — 실 웹소켓 플러그인·세션 FSM·
 * 실 Mongo 저장소·실 SaveEngine(FakeClock — 주기 flush 없음, 영속은 종료 flush뿐)을
 * `mongoSocketHarness.testutil`로 조립한다(`itemDropContainer.save.integration.test.ts` 선례).
 *
 * 흐름: 앱 1에서 바닥 방어구(BODY)·무기(WIELD)를 줍고 입어·무장 → 소켓 해제 → SaveEngine 종료 flush →
 * Mongo 문서에서 착용 상태 확인 → 같은 Mongo 위 새 앱(앱 2)으로 재진입해 진입 스냅샷의 착용 상태 확인.
 * 공격하지 않으므로 굴림 mock을 두지 않는다. 응답 프레임은 `enterWorld` reader로만 읽는다(프레임마다 와이어 스키마 검증).
 */

const COOKIE = 'equip-save-cookie'
const ACCOUNT = 'equip-save-account'
const CHAR = 'equip-save-char'
const ROOM = 310
const ARMOR_NAME = '가죽갑옷'
const SWORD_NAME = '장검'
const BODY_SLOT = 0
const WIELD_SLOT = 19

const ACCOUNTS: readonly HarnessAccount[] = [
  {
    cookie: COOKIE,
    accountId: ACCOUNT,
    character: { characterId: CHAR, name: '갑순', class: 4, race: 1, level: 7 },
  },
]

let mongo: MongoTestDb

beforeAll(async () => {
  mongo = await createMongoTestDb('muhan_equip_live_world_save_test')
}, 60_000)

afterAll(async () => {
  await mongo.cleanup()
})

/** 바닥 방어구·무기 — 게이트 통과 근거는 구현 계획 Story 11 "픽스처 게이트 대조". */
function floorArmorAndSword(): ItemInstance[] {
  return [
    makeItem(`${ROOM}:armor`, ARMOR_NAME, NO_FLAGS, [], {
      type: ARMOR,
      wearflag: BODY,
      armor: 2,
      shotscur: 10,
      shotsmax: 10,
      weight: 2,
      value: 30,
    }),
    makeItem(`${ROOM}:sword`, SWORD_NAME, NO_FLAGS, [], {
      type: SHARP,
      wearflag: WIELD,
      ndice: 1,
      sdice: 10,
      pdice: 0,
      shotscur: 10,
      shotsmax: 10,
      weight: 2,
      value: 30,
    }),
  ]
}

/** 진입 스냅샷에서 id의 착용 상태. */
function equipStateIn(event: ServerEvent, id: string): { equipped: boolean; slot: number | null } {
  if (event.type !== 'inventory:snapshot') throw new Error(`스냅샷 아님: ${event.type}`)
  const item = event.items.find((i) => i.id === id)
  if (item === undefined) throw new Error(`스냅샷에 없음: ${id}`)
  return { equipped: item.equipped, slot: item.slot }
}

describe('입어·무장 → 저장 → 재로그인 (실 소켓 · 실 Mongo)', () => {
  let repos: MongoRepos
  let savedEnv: NodeJS.ProcessEnv
  let apps: MongoSocketApp[]

  beforeAll(async () => {
    repos = await createMongoRepos(mongo.db, makeTemplateIndex([]), { warn: vi.fn() })
  })

  beforeEach(async () => {
    await mongo.db.collection('characters').deleteMany({})
    await mongo.db.collection('objects').deleteMany({})
    await repos.characters.insert(
      makeCharacter({ _id: CHAR, name: '갑순', accountId: ACCOUNT, currentRoom: ROOM }),
    )
    // 재접속 grace를 1ms로 낮춰 close 뒤 엔트리가 곧 해제되게 한다(형제 저장 통합 테스트 관례).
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

  interface Session {
    readonly h: MongoSocketApp
    readonly client: WebSocket
    readonly s: EnteredSession
  }

  /** 새 앱(재시작)을 같은 Mongo 위에 띄우고 fresh 진입한다. */
  async function startAndEnter(roomItems: ItemInstance[] = []): Promise<Session> {
    const room = makeRoom({ roomId: ROOM, name: '창고', items: roomItems })
    const h = buildMongoSocketApp(repos, [room], ACCOUNTS, { warn: vi.fn(), error: vi.fn() })
    apps.push(h)
    const client = connect(await listen(h), COOKIE)
    const s = await enterWorld(client, CHAR)
    expect(s.entered).toMatchObject({ type: 'session:entered', characterId: CHAR })
    expect(s.inventory).toMatchObject({ type: 'inventory:snapshot', reason: 'entry' })
    return { h, client, s }
  }

  function send(session: Session, command: Record<string, unknown>): void {
    session.client.send(JSON.stringify(command))
  }

  /** 줍기 → `inventory:added`의 새 `_id`. 줍기 응답의 마지막 프레임 `world:room`까지 소비한다. */
  async function pickUpThroughRoom(session: Session, target: string): Promise<string> {
    send(session, { type: 'item:get', target })
    const id = (await nextOfType(session.s.reader, 'inventory:added')).item.id
    expect(await session.s.reader.next()).toMatchObject({ type: 'world:room' })
    return id
  }

  it('입은 방어구(slot 0)와 무장한 장검(slot 19)이 저장되고 새 앱 재진입 스냅샷에 그대로 남는다', async () => {
    // 1단계(앱 1) — 줍기.
    const first = await startAndEnter(floorArmorAndSword())
    expect(snapshotIds(first.s.inventory)).toEqual([])
    const armorId = await pickUpThroughRoom(first, ARMOR_NAME)
    const swordId = await pickUpThroughRoom(first, SWORD_NAME)

    // 2단계(앱 1) — 입어·무장. 응답 프레임을 건너뛰지 않고 순서대로 읽는다.
    send(first, { type: 'item:wear', objectId: armorId })
    expect(await first.s.reader.next()).toEqual({
      type: 'inventory:updated',
      items: [
        { id: armorId, name: ARMOR_NAME, equipped: true, slot: BODY_SLOT, equipVerb: 'wear' },
      ],
    })
    expect(await first.s.reader.next()).toEqual({
      type: 'item:equipped',
      action: 'wear',
      items: [ARMOR_NAME],
      wearflag: BODY,
    })
    send(first, { type: 'item:wield', objectId: swordId })
    expect(await first.s.reader.next()).toEqual({
      type: 'inventory:updated',
      items: [
        { id: swordId, name: SWORD_NAME, equipped: true, slot: WIELD_SLOT, equipVerb: 'wield' },
      ],
    })
    expect(await first.s.reader.next()).toEqual({
      type: 'item:equipped',
      action: 'wield',
      items: [SWORD_NAME],
      wearflag: null,
    })

    // 3단계(앱 1 종료·저장) — 소켓 해제 → flush → Mongo 문서 직접 확인.
    await closeAndWaitForRelease(first.h, first.client, CHAR, ROOM)
    await first.h.saveEngine.shutdown()
    expect(await repos.objects.findById(armorId)).toMatchObject({
      _id: armorId,
      equipped: true,
      slot: BODY_SLOT,
    })
    expect(await repos.objects.findById(swordId)).toMatchObject({
      _id: swordId,
      equipped: true,
      slot: WIELD_SLOT,
    })

    // 4단계(앱 2) — 같은 Mongo 위 새 앱으로 재진입. 진입 스냅샷의 착용 상태가 유지된다.
    const second = await startAndEnter()
    expect([...snapshotIds(second.s.inventory)].sort()).toEqual([armorId, swordId].sort())
    expect(equipStateIn(second.s.inventory, armorId)).toEqual({ equipped: true, slot: BODY_SLOT })
    expect(equipStateIn(second.s.inventory, swordId)).toEqual({ equipped: true, slot: WIELD_SLOT })
  })
})
