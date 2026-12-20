import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest'
import type { Db } from 'mongodb'
import { compareIdBytes, type ItemInstance, type RoomNode } from 'shared'
import { SaveEngine } from '../save/saveEngine.js'
import { NOOP_LOGGER } from '../save/logger.js'
import { CharacterRepository } from '../repo/characterRepository.js'
import { BankRepository } from '../repo/bankRepository.js'
import { WorldRepository } from '../repo/worldRepository.js'
import { ObjectRepository } from '../repo/objectRepository.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { FakeClock } from '../util/clock.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { flagsHex, makeCreature, makeItem, makeRoom } from '../world/roomFixtures.testutil.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { createWorldRuntime } from '../world/worldRuntime.js'
import { createLiveWorldWiring, type LiveWorldWiringBundle } from './liveWorldWiring.js'
import { createCommandRegistry, dispatch } from './router.js'
import { createNoopChannelAdapter } from './noopChannelAdapter.js'
import { createPermissivePermissionAdapter } from './permissivePermissionAdapter.js'
import {
  makeObjectInstance,
  makeObjectTemplate,
  makeTemplateIndex,
} from '../items/objectFixtures.testutil.js'
import type { WebSocket } from 'ws'
import { resetConfigForTests } from '../config/env.js'
import { F_ISSET, OHIDDN, OPERM2, OPERMT } from '../world/hexFlags.js'
import { SCROLL } from '../items/taxonomy.js'
import { resolveCarriedObject } from '../items/carriedTargetResolver.js'
import { composeCharacterFlags } from '../character/flags.js'
import { CHARACTERS_COLLECTION } from '../world/markCharacterDirty.js'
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
  type HarnessAccount,
  type MongoRepos,
  type MongoSocketApp,
} from './mongoSocketHarness.testutil.js'

/**
 * 금화 줍기 저장 통합 테스트(#196 Story 10, spec G6 (b)) — 처치 금화를 `item:get`으로 주운 뒤 기존 write-behind
 * 경로(`SaveEngine.shutdown()`의 dirty flush)를 비우면 Mongo 캐릭터 문서의 `gold`가 늘어난 값이다.
 *
 * 조립: 인메모리 Mongo(`createMongoTestDb`) + 실 `CharacterRepository`·`ObjectRepository` + 실 `SaveEngine`
 * (FakeClock·즉시 backoff — `saveEngine.integration.test.ts` 관례). 묶음의 `markDirty`·`peekPending`을 엔진에
 * 연결해 `createLiveWorldWiring`을 만든다(boot `index.ts` 미러). 처치는 wiring이 조립한 프로덕션 사망 seam
 * 인스턴스(`attackDeps.fireCreatureDeath`)를 직접 불러 굴림 없이 결정적으로 일으킨다.
 */

const ROOM_ID = 100
const CHAR = 'char-get-save'
const START_GOLD = 100
const GOLD = 500
const CREATURE_ID = `${ROOM_ID}:c0`

// 파일당 1개의 인메모리 Mongo — 아래 두 describe가 공유한다(각자 beforeEach에서 컬렉션을 비운다).
let harness: MongoTestDb

beforeAll(async () => {
  harness = await createMongoTestDb('muhan_get_live_world_save_test')
}, 60_000)

afterAll(async () => {
  await harness.cleanup()
})

describe('금화 줍기 → write-behind 저장 (integration)', () => {
  let db: Db
  let charRepo: CharacterRepository
  let bankRepo: BankRepository
  let worldRepo: WorldRepository
  let objectRepo: ObjectRepository

  beforeAll(async () => {
    db = harness.db
    objectRepo = new ObjectRepository(db, makeTemplateIndex([]), { warn: vi.fn() })
    charRepo = new CharacterRepository(db, objectRepo)
    bankRepo = new BankRepository(db, objectRepo)
    worldRepo = new WorldRepository(db)
    await objectRepo.init()
    await charRepo.init()
    await bankRepo.init()
  })

  beforeEach(async () => {
    await db.collection('characters').deleteMany({})
    await db.collection('objects').deleteMany({})
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  it('처치 금화를 주운 뒤 shutdown()의 flush가 Mongo gold를 시작값 + value로 남긴다', async () => {
    await charRepo.insert(
      makeCharacter({
        _id: CHAR,
        name: '갑돌',
        accountId: `acct-${CHAR}`,
        currentRoom: ROOM_ID,
        gold: START_GOLD,
      }),
    )

    const saveEngine = new SaveEngine(charRepo, bankRepo, worldRepo, objectRepo, NOOP_LOGGER, {
      clock: new FakeClock(),
      queueOptions: { sleep: () => Promise.resolve() },
    })
    saveEngine.start()

    const dead = makeCreature(CREATURE_ID, '고블린', { gold: GOLD, enemies: [] })
    const room = makeRoom({ roomId: ROOM_ID, name: '전투장', creatures: [dead] })
    const worldGraph = new Map<number, RoomNode>([[ROOM_ID, room]])
    const now = (): number => 0
    const worldRuntime = createWorldRuntime(worldGraph, { now, templates: new Map(), events: [] })
    const bundle: LiveWorldWiringBundle = {
      worldGraph,
      liveRegistry: createLiveCharacterRegistry(),
      characterRepo: charRepo,
      spawnTemplates: worldRuntime.templates,
      alloc: worldRuntime.alloc,
      markDirty: (collection, id, snapshot) => saveEngine.markDirty(collection, id, snapshot),
      markDirtyRelocating: (collection, id, snapshot) =>
        saveEngine.markDirtyRelocating(collection, id, snapshot),
      peekPending: (collection, id) => saveEngine.peekPending(collection, id),
      peekPendingObjects: () => saveEngine.peekPendingObjects(),
      whenUnfenced: () => Promise.resolve(),
      currentHour: () => 12,
      now,
      onRoomEntered: worldRuntime.onRoomEntered,
      onRoomLeft: worldRuntime.onRoomLeft,
      logger: { warn: vi.fn(), error: vi.fn() },
    }
    // 묶음의 꼬리 이동 seam이 실 SaveEngine으로 위임되는지 1회 단정한다(markDirty로 잘못 위임해도 타입은
    // 통과한다). 문서가 없는 id라 shutdown flush의 멱등 삭제는 아무것도 지우지 않는다.
    bundle.markDirtyRelocating('objects', 'probe-obj', { _id: 'probe-obj', deleted: true })
    expect(saveEngine.peekPending('objects', 'probe-obj')).toEqual({ deleted: true })

    const wiring = createLiveWorldWiring(bundle)

    // 진입 — hydrate(Mongo 로드) → place.
    const live = await wiring.liveWorldBinding.entry.hydrate(CHAR)
    wiring.liveWorldBinding.entry.place(live)

    // 처치 — 프로덕션 사망 seam 인스턴스가 금화를 방 바닥에 넣는다.
    wiring.attackDeps.fireCreatureDeath(dead, room, now())
    expect(room.items.map((i) => i.instanceId)).toContain(`${CREATURE_ID}:gold`)

    // 줍기 — wiring의 getDeps로 등록한 레지스트리로 디스패치한다.
    const registry = createCommandRegistry(createNoopChannelAdapter({ info: vi.fn() }), {
      get: wiring.getDeps,
    })
    const result = dispatch(
      registry,
      { type: 'item:get', target: '동전', id: 'g1' },
      { accountId: `acct-${CHAR}`, characterId: CHAR },
      createPermissivePermissionAdapter(),
    )
    expect(result.events[0]).toMatchObject({ type: 'item:gotGold', gold: START_GOLD + GOLD })

    // 주기 flush 전에는 Mongo가 아직 시작값이다(write-behind) — shutdown()이 dirty를 비운다.
    expect((await charRepo.findById(CHAR))?.gold).toBe(START_GOLD)
    await saveEngine.shutdown()

    expect((await charRepo.findById(CHAR))?.gold).toBe(START_GOLD + GOLD)
  })
})

// ── 줍기·저장·재접속 통합(#222 Story 13, spec G8) ─────────────────────────────────────────────────
//
// 위 금화 케이스는 wiring을 직접 부르고 소켓·FSM을 거치지 않는다. 아래 케이스들은 실 웹소켓 플러그인·세션
// 진입 FSM·실 Mongo 저장소 4종·실 SaveEngine(FakeClock — 주기 flush 없음)을 `mongoSocketHarness.testutil`로
// 조립해 줍기 → 저장 → 재접속 경로를 관통한다. 메모리 Map 저장소(`reconnectRevert.testutil`)는 승격을
// 건너뛰고 `localeCompare`로 정렬하므로 쓰지 않는다.

const SAVE_COOKIE = 'save-e2e-cookie'
const SAVE_ACCOUNT = 'save-e2e-account'
const SAVE_CHAR = 'save-e2e-char'
const SAVE_ROOM = 200

/** v1 시드 문서의 템플릿 — 저장소 읽기 경계가 이 이름으로 승격한다(T13.5). */
const GRIND_OBJNUM = 900
const GRIND_NAME = '연마책'
const TEMPLATES = makeTemplateIndex([
  makeObjectTemplate({ objnum: GRIND_OBJNUM, name: GRIND_NAME }),
])

/** 비법서 이름 — study 게이트를 모두 통과하는 속성으로 만든다(SCROLL·ndice 0·주문 12번·flags 0). */
const BOOK_NAME = '혼동비서'
const BOOK_SPELL_NO = 12
const BOOK_PROPS = { type: SCROLL, magicpower: BOOK_SPELL_NO + 1, ndice: 0, weight: 1 } as const

const ACCOUNTS: readonly HarnessAccount[] = [
  {
    cookie: SAVE_COOKIE,
    accountId: SAVE_ACCOUNT,
    character: { characterId: SAVE_CHAR, name: '갑순', class: 4, race: 1, level: 7 },
  },
]

/** 방 바닥 비법서 — 줍기·학습 케이스(T13.2 (1)(2))의 대상. */
function floorBook(): ItemInstance {
  return makeItem(`${SAVE_ROOM}:book`, BOOK_NAME, flagsHex(), [], BOOK_PROPS)
}

/** 원시 objects 문서(검증 전) — `_id` 외 필드는 키 존재·값을 그대로 본다. */
interface RawObjectDocument {
  _id: string
  [key: string]: unknown
}

describe('줍기 → 저장 → 재접속 (실 소켓 · 실 Mongo)', () => {
  let repos: MongoRepos
  let savedEnv: NodeJS.ProcessEnv
  let apps: MongoSocketApp[]

  beforeAll(async () => {
    repos = await createMongoRepos(harness.db, TEMPLATES, { warn: vi.fn() })
  })

  beforeEach(async () => {
    await harness.db.collection('characters').deleteMany({})
    await harness.db.collection('objects').deleteMany({})
    await repos.characters.insert(
      makeCharacter({
        _id: SAVE_CHAR,
        name: '갑순',
        accountId: SAVE_ACCOUNT,
        currentRoom: SAVE_ROOM,
      }),
    )
    // 재접속 grace를 스키마 최소값(1ms)으로 낮춘다 — 기본값으로는 close 뒤에도 link-dead 엔트리가 살아 있어
    // 재진입이 resumed(재적재 없음)로 빠진다. 설정 캐시를 비운 뒤 앱을 만든다.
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

  /** 새 앱(새 레지스트리·새 SaveEngine·새 월드 그래프)을 같은 Mongo 위에 띄운다. */
  async function startApp(
    roomItems: ItemInstance[] = [],
  ): Promise<{ h: MongoSocketApp; url: string }> {
    const room = makeRoom({ roomId: SAVE_ROOM, name: '서고', items: roomItems })
    const h = buildMongoSocketApp(repos, [room], ACCOUNTS, { warn: vi.fn(), error: vi.fn() })
    apps.push(h)
    return { h, url: await listen(h) }
  }

  /** 새 소켓으로 진입하고 fresh 진입(`session:entered`)임을 단정한다. */
  async function enterFresh(
    url: string,
  ): Promise<{ client: WebSocket; s: Awaited<ReturnType<typeof enterWorld>> }> {
    const client = connect(url, SAVE_COOKIE)
    const s = await enterWorld(client, SAVE_CHAR)
    expect(s.entered).toMatchObject({ type: 'session:entered', characterId: SAVE_CHAR })
    expect(s.room).toMatchObject({ type: 'world:room', roomId: SAVE_ROOM })
    expect(s.inventory).toMatchObject({ type: 'inventory:snapshot', reason: 'entry' })
    return { client, s }
  }

  /** `item:get`을 보내 `item:got → inventory:added → world:room`을 받고 새 소유 문서 `_id`를 돌려준다. */
  async function pickUp(
    client: WebSocket,
    s: Awaited<ReturnType<typeof enterWorld>>,
    target: string,
  ): Promise<string> {
    client.send(JSON.stringify({ type: 'item:get', target, id: 'g1' }))
    expect(await s.reader.next()).toEqual({ type: 'item:got', itemName: target })
    const added = await s.reader.next()
    expect(added).toMatchObject({ type: 'inventory:added', item: { name: target } })
    expect(await s.reader.next()).toMatchObject({ type: 'world:room', roomId: SAVE_ROOM })
    if (added.type !== 'inventory:added') throw new Error('inventory:added 가 아니다')
    return added.item.id
  }

  /** `progress:study`를 보내 `progress:studied.consumedObjectId`를 돌려준다. */
  async function study(
    client: WebSocket,
    s: Awaited<ReturnType<typeof enterWorld>>,
  ): Promise<string> {
    client.send(JSON.stringify({ type: 'progress:study', target: BOOK_NAME, id: 'st1' }))
    const studied = await nextOfType(s.reader, 'progress:studied')
    expect(studied.spellNo).toBe(BOOK_SPELL_NO)
    return studied.consumedObjectId
  }

  /** objects 라우트 미영속 스냅샷 중 `id`의 것 — 없으면 `undefined`. */
  function pendingObject(h: MongoSocketApp, id: string): unknown {
    return h.saveEngine
      .peekPendingObjects()
      .find((snap) => typeof snap === 'object' && snap !== null && '_id' in snap && snap._id === id)
  }

  it('T13.1 줍고 shutdown한 소유 문서가 v2로 저장되고 새 앱의 새 세션 진입 스냅샷에 나타난다', async () => {
    // OPERMT·OHIDDN을 든 방 바닥 일반 아이템 — 줍기가 OPERMT 해제·OPERM2 설정·OHIDDN 해제를 한다.
    const sword = makeItem(`${SAVE_ROOM}:sword`, '은장검', flagsHex(OPERMT, OHIDDN), [], {
      type: 5,
      weight: 3,
      value: 70,
    })
    const first = await startApp([sword])
    const { client, s } = await enterFresh(first.url)
    expect(snapshotIds(s.inventory)).toEqual([])

    const pickedId = await pickUp(client, s, '은장검')

    await closeAndWaitForRelease(first.h, client, SAVE_CHAR, SAVE_ROOM)
    // shutdown 전에는 아직 Mongo에 없다(write-behind) — 아래 원시 문서는 shutdown의 flush가 쓴 것이다.
    expect(await repos.objects.findById(pickedId)).toBeNull()
    await first.h.saveEngine.shutdown()

    const raw = await harness.db.collection<RawObjectDocument>('objects').findOne({ _id: pickedId })
    expect(raw).not.toBeNull()
    expect(raw?.schemaVersion).toBe(2)
    expect(raw !== null && Object.hasOwn(raw, 'objnum')).toBe(false)
    const flags = String(raw?.flags)
    expect(F_ISSET(flags, OPERMT)).toBe(false)
    expect(F_ISSET(flags, OPERM2)).toBe(true)
    expect(F_ISSET(flags, OHIDDN)).toBe(false)
    expect(raw?.owner).toEqual({ type: 'character', id: SAVE_CHAR })

    const owned = await repos.objects.findByOwner({ type: 'character', id: SAVE_CHAR })
    expect(owned.find((o) => o._id === pickedId)).toMatchObject({
      schemaVersion: 2,
      name: '은장검',
    })

    expect(first.h.saveEngine.peekPendingObjects()).toEqual([])
    expect(first.h.saveEngine.peekPending(CHARACTERS_COLLECTION, SAVE_CHAR)).toBeUndefined()

    // 같은 Mongo 위의 새 앱(재시작) — 새 소켓 진입 스냅샷이 저장소에서 읽은 그 `_id`를 싣는다.
    const second = await startApp()
    const re = await enterFresh(second.url)
    expect(snapshotIds(re.s.inventory)).toContain(pickedId)
  })

  describe('T13.2 flush 전 재로그인(엔트리 해제 뒤 같은 앱에 새 소켓)', () => {
    it('(1) 줍기만 — 재진입 스냅샷에 주운 `_id`가 있다', async () => {
      const { h, url } = await startApp([floorBook()])
      const { client, s } = await enterFresh(url)
      const pickedId = await pickUp(client, s, BOOK_NAME)

      await closeAndWaitForRelease(h, client, SAVE_CHAR, SAVE_ROOM)
      // flush 미실행 — 그 id의 upsert가 pending에 남아 있고 Mongo에는 없다.
      expect(pendingObject(h, pickedId)).toMatchObject({ _id: pickedId, name: BOOK_NAME })
      expect(await repos.objects.findById(pickedId)).toBeNull()

      const re = await enterFresh(url)
      expect(snapshotIds(re.s.inventory)).toContain(pickedId)
    })

    it('(2) 줍고 학습 — consumedObjectId가 주운 `_id`이고 재진입 스냅샷에 없다', async () => {
      const { h, url } = await startApp([floorBook()])
      const { client, s } = await enterFresh(url)
      const pickedId = await pickUp(client, s, BOOK_NAME)
      expect(await study(client, s)).toBe(pickedId)

      await closeAndWaitForRelease(h, client, SAVE_CHAR, SAVE_ROOM)
      expect(pendingObject(h, pickedId)).toEqual({ _id: pickedId, deleted: true })

      const re = await enterFresh(url)
      expect(snapshotIds(re.s.inventory)).not.toContain(pickedId)
    })

    it('(3) Mongo에 저장된 비법서 학습 — consumedObjectId가 시드 `_id`이고 재진입 스냅샷에 없다', async () => {
      const seededId = 'seed-study-book'
      await repos.objects.insert(
        makeObjectInstance({
          _id: seededId,
          owner: { type: 'character', id: SAVE_CHAR },
          name: BOOK_NAME,
          ...BOOK_PROPS,
        }),
      )
      const { h, url } = await startApp()
      const { client, s } = await enterFresh(url)
      // 실제 CharacterRepository.hydrateInventory → ObjectRepository.findByOwner 경로로 적재됐다.
      expect(snapshotIds(s.inventory)).toEqual([seededId])
      expect(await study(client, s)).toBe(seededId)

      await closeAndWaitForRelease(h, client, SAVE_CHAR, SAVE_ROOM)
      expect(pendingObject(h, seededId)).toEqual({ _id: seededId, deleted: true })
      // 저장소에는 아직 남아 있다 — 재진입 스냅샷에서 빠지는 것은 pending 툼스톤 겹치기 덕이다.
      expect(await repos.objects.findById(seededId)).not.toBeNull()

      const re = await enterFresh(url)
      expect(snapshotIds(re.s.inventory)).not.toContain(seededId)
    })
  })

  it('T13.5 혼재 id(v1 시드 + 주운 v2)의 서수 해석이 재접속 전후 같고 compareIdBytes 오름차순이다', async () => {
    // 원시 v1 문서 3건(같은 템플릿 = 같은 이름). 셋째는 보충 평면 문자(U+1D11E)를 포함한다.
    const v1Ids = ['seed-book', '연마책-1', '연마책-\u{1D11E}']
    await harness.db.collection<RawObjectDocument>('objects').insertMany(
      v1Ids.map((_id) => ({
        _id,
        objnum: GRIND_OBJNUM,
        type: 5,
        owner: { type: 'character', id: SAVE_CHAR },
        slot: null,
        equipped: false,
        value: 10,
        shotscur: 0,
        schemaVersion: 1,
      })),
    )
    const floor = makeItem(`${SAVE_ROOM}:grind`, GRIND_NAME, flagsHex(), [], { type: 5, weight: 1 })
    const first = await startApp([floor])
    const { client, s } = await enterFresh(first.url)
    // 승격 경계를 거친 첫 진입 — Mongo `_id` 정렬이 compareIdBytes 오름차순과 같다.
    expect(snapshotIds(s.inventory)).toEqual([...v1Ids].sort(compareIdBytes))

    const pickedId = await pickUp(client, s, GRIND_NAME)
    const allIds = [...v1Ids, pickedId].sort(compareIdBytes)

    /** 라이브 인벤에서 서수 1..N이 해석하는 `_id` 목록. */
    const resolveOrdinals = (h: MongoSocketApp): string[] => {
      const live = h.liveRegistry.get(SAVE_CHAR)
      if (live === undefined) throw new Error('라이브 엔트리가 없다')
      const flags = composeCharacterFlags(live.character, 0)
      return allIds.map(
        (_, i) =>
          resolveCarriedObject(live.inventory, GRIND_NAME, flags, i + 1)?.instance._id ?? '',
      )
    }
    const before = resolveOrdinals(first.h)
    expect(before).toEqual(allIds)
    // 소켓으로 본 소지품 목록도 같은 순서다.
    client.send(JSON.stringify({ type: 'inventory:list', id: 'inv-1' }))
    expect(snapshotIds(await nextOfType(s.reader, 'inventory:snapshot'))).toEqual(allIds)

    await closeAndWaitForRelease(first.h, client, SAVE_CHAR, SAVE_ROOM)
    await first.h.saveEngine.shutdown()

    // 새 앱 — 실 저장소(v1 승격 + Mongo 정렬)로 재적재한 인벤.
    const second = await startApp()
    const re = await enterFresh(second.url)
    expect(snapshotIds(re.s.inventory)).toEqual(allIds)
    expect(resolveOrdinals(second.h)).toEqual(before)
  })
})
