import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest'
import type { Db } from 'mongodb'
import type { RoomNode } from 'shared'
import { SaveEngine } from '../save/saveEngine.js'
import { NOOP_LOGGER } from '../save/logger.js'
import { CharacterRepository } from '../repo/characterRepository.js'
import { BankRepository } from '../repo/bankRepository.js'
import { WorldRepository } from '../repo/worldRepository.js'
import { ObjectRepository } from '../repo/objectRepository.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { FakeClock } from '../util/clock.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { makeCreature, makeRoom } from '../world/roomFixtures.testutil.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { createWorldRuntime } from '../world/worldRuntime.js'
import { createLiveWorldWiring, type LiveWorldWiringBundle } from './liveWorldWiring.js'
import { createCommandRegistry, dispatch } from './router.js'
import { createNoopChannelAdapter } from './noopChannelAdapter.js'
import { createPermissivePermissionAdapter } from './permissivePermissionAdapter.js'
import { makeTemplateIndex } from '../items/objectFixtures.testutil.js'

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

describe('금화 줍기 → write-behind 저장 (integration)', () => {
  let harness: MongoTestDb
  let db: Db
  let charRepo: CharacterRepository
  let bankRepo: BankRepository
  let worldRepo: WorldRepository
  let objectRepo: ObjectRepository

  beforeAll(async () => {
    harness = await createMongoTestDb('muhan_get_live_world_save_test')
    db = harness.db
    objectRepo = new ObjectRepository(db, makeTemplateIndex([]), { warn: vi.fn() })
    charRepo = new CharacterRepository(db, objectRepo)
    bankRepo = new BankRepository(db, objectRepo)
    worldRepo = new WorldRepository(db)
    await objectRepo.init()
    await charRepo.init()
    await bankRepo.init()
  }, 60_000)

  afterAll(async () => {
    await harness.cleanup()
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
