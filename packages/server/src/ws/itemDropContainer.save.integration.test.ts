import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest'
import type { WebSocket } from 'ws'
import type { ItemInstance } from 'shared'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { resetConfigForTests } from '../config/env.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { flagsHex, makeItem, makeRoom, NO_FLAGS } from '../world/roomFixtures.testutil.js'
import { makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { CONTAINER } from '../items/taxonomy.js'
import { OCONTN } from '../world/hexFlags.js'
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
 * 넣기·꺼내기·버리기 → 저장 → 재로그인 통합 테스트(#224 Story 14 T14.2, 스펙 §3.3 저장 순서) — 실 웹소켓
 * 플러그인·세션 FSM·실 Mongo 저장소 4종·실 SaveEngine(FakeClock — 주기 flush 없음, 영속은 `shutdown()`뿐)을
 * `mongoSocketHarness.testutil`로 조립한다(`getLiveWorld.save.integration.test.ts` 선례).
 *
 * 흐름(앱 1벌 = 재시작 1회, 같은 Mongo 위에 새 앱을 띄운다):
 *   1. 바닥 단검·보따리 줍기 → 단검을 소지 보따리에 넣기 → 종료·flush.
 *   2. 재로그인 — 스냅샷에 보따리만, Mongo 보따리 문서 `contains`에 단검. 꺼내기 → 종료·flush.
 *   3. 재로그인 — 스냅샷에 새 `_id` 단검·보따리, 보따리 `contains` 빈 배열. 버리기(바닥 `drop:<id>`) → 종료·flush.
 *   4. 버린 단검 문서가 Mongo에서 삭제됐고(툼스톤 반영) 재로그인 스냅샷에 보따리만 남는다.
 *
 * flush 전 재로그인(pending overlay) 흐름 — 앱 1에서 단검·빈 보따리를 저장소에 남긴 뒤, 앱 2 하나에서 넣기·꺼내기·
 * 버리기마다 flush 없이 엔트리만 해제(grace 1ms)하고 같은 앱에 새 소켓으로 재진입한다. 재진입 hydrate는
 * `overlayPendingObjects`로 저장소 위에 pending(툼스톤·컨테이너 upsert·새 문서)을 겹치므로, 스냅샷·라이브 보따리
 * 내용물이 저장소(앱 1 상태 그대로)가 아니라 pending을 따라야 한다.
 */

const COOKIE = 'drop-save-cookie'
const ACCOUNT = 'drop-save-account'
const CHAR = 'drop-save-char'
const ROOM = 300
const DAGGER = '단검'
const BAG = '보따리'

const ACCOUNTS: readonly HarnessAccount[] = [
  {
    cookie: COOKIE,
    accountId: ACCOUNT,
    character: { characterId: CHAR, name: '갑순', class: 4, race: 1, level: 7 },
  },
]

let mongo: MongoTestDb

beforeAll(async () => {
  mongo = await createMongoTestDb('muhan_item_drop_container_save_test')
}, 60_000)

afterAll(async () => {
  await mongo.cleanup()
})

/** 바닥 단검·보따리(OCONTN, 용량 5). 내용물 배열은 호출마다 새로 만든다(#225). */
function floorDaggerAndBag(): ItemInstance[] {
  return [
    makeItem(`${ROOM}:dagger`, DAGGER, NO_FLAGS, [], { type: 1, weight: 2, value: 30 }),
    makeItem(`${ROOM}:bag`, BAG, flagsHex(OCONTN), [], { type: CONTAINER, weight: 1, shotsmax: 5 }),
  ]
}

describe('넣기·꺼내기·버리기 → 저장 → 재로그인 (실 소켓 · 실 Mongo)', () => {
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

  /** 소켓을 닫아 엔트리를 해제한 뒤 SaveEngine을 flush한다(write-behind 영속). */
  async function closeAndFlush(session: Session): Promise<void> {
    await closeAndWaitForRelease(session.h, session.client, CHAR, ROOM)
    await session.h.saveEngine.shutdown()
  }

  function send(session: Session, command: Record<string, unknown>): void {
    session.client.send(JSON.stringify(command))
  }

  /** 줍기 → `inventory:added`의 새 `_id`. */
  async function pickUp(session: Session, target: string): Promise<string> {
    send(session, { type: 'item:get', target })
    return (await nextOfType(session.s.reader, 'inventory:added')).item.id
  }

  /** Mongo의 캐릭터 소유 보따리 문서. */
  async function storedBag(): Promise<{ _id: string; contains: readonly { name: string }[] }> {
    const owned = await repos.objects.findByOwner({ type: 'character', id: CHAR })
    const bag = owned.find((o) => o.name === BAG)
    if (bag === undefined) throw new Error('Mongo에 보따리 문서 없음')
    return bag
  }

  /** 1단계 — 줍고 넣은 뒤 flush. 단검·보따리 `_id`를 돌려준다. */
  async function pickUpAndPut(): Promise<{ daggerId: string; bagId: string }> {
    const first = await startAndEnter(floorDaggerAndBag())
    expect(snapshotIds(first.s.inventory)).toEqual([])
    const daggerId = await pickUp(first, DAGGER)
    const bagId = await pickUp(first, BAG)
    send(first, { type: 'item:put', objectId: daggerId, containerObjectId: bagId, id: 'p1' })
    expect(await nextOfType(first.s.reader, 'inventory:removed')).toEqual({
      type: 'inventory:removed',
      ids: [daggerId],
    })
    expect(await first.s.reader.next()).toMatchObject({ type: 'item:put', items: [DAGGER] })
    await closeAndFlush(first)
    return { daggerId, bagId }
  }

  /** 2단계 — 재로그인 확인 뒤 꺼내기·flush. 꺼낸 새 `_id`를 돌려준다. */
  async function reloginAndTake(daggerId: string, bagId: string): Promise<string> {
    const second = await startAndEnter()
    expect(snapshotIds(second.s.inventory)).toEqual([bagId])
    // 넣은 단검은 독립 소유 문서가 아니라 보따리 문서의 내장 내용물로 남는다(툼스톤 + 컨테이너 upsert).
    expect(await repos.objects.findById(daggerId)).toBeNull()
    expect((await storedBag()).contains.map((c) => c.name)).toEqual([DAGGER])

    send(second, { type: 'item:take', containerObjectId: bagId, target: DAGGER, id: 't1' })
    expect(await nextOfType(second.s.reader, 'item:taken')).toMatchObject({ items: [DAGGER] })
    const takenId = (await nextOfType(second.s.reader, 'inventory:added')).item.id
    expect(takenId).not.toBe(daggerId)
    await closeAndFlush(second)
    return takenId
  }

  /** 3단계 — 재로그인 확인 뒤 버리기·flush. 바닥 `drop:<id>` 등장을 단언한다. */
  async function reloginAndDrop(takenId: string, bagId: string): Promise<void> {
    const third = await startAndEnter()
    expect([...snapshotIds(third.s.inventory)].sort()).toEqual([bagId, takenId].sort())
    expect((await storedBag()).contains).toEqual([])
    expect(await repos.objects.findById(takenId)).toMatchObject({ _id: takenId, name: DAGGER })

    send(third, { type: 'item:drop', objectId: takenId, id: 'd1' })
    expect(await nextOfType(third.s.reader, 'inventory:removed')).toEqual({
      type: 'inventory:removed',
      ids: [takenId],
    })
    expect(await third.s.reader.next()).toEqual({
      type: 'item:dropped',
      items: [DAGGER],
      sacrificed: false,
      all: false,
    })
    const view = await third.s.reader.next()
    if (view.type !== 'world:room') throw new Error(`world:room 이 아니다: ${view.type}`)
    expect(view.items.map((i) => i.instanceId)).toEqual([`drop:${takenId}`])
    await closeAndFlush(third)
  }

  /** objects 라우트 미영속 스냅샷 중 `id`의 것 — 없으면 `undefined`. */
  function pendingObject(h: MongoSocketApp, id: string): unknown {
    return h.saveEngine
      .peekPendingObjects()
      .find((snap) => typeof snap === 'object' && snap !== null && '_id' in snap && snap._id === id)
  }

  /** 라이브 소지품의 보따리 내용물 이름 — 재진입 hydrate 결과(저장소 + pending 겹치기)를 본다. */
  function liveBagContents(h: MongoSocketApp, bagId: string): string[] {
    const bag = h.liveRegistry.get(CHAR)?.inventory.find((o) => o._id === bagId)
    if (bag === undefined) throw new Error('라이브 소지품에 보따리 없음')
    return bag.contains.map((c) => c.name)
  }

  /** 같은 앱에 새 소켓으로 fresh 재진입한다(엔트리 해제 뒤라 hydrate가 다시 돈다). */
  async function reenter(h: MongoSocketApp, url: string): Promise<Session> {
    const client = connect(url, COOKIE)
    const s = await enterWorld(client, CHAR)
    expect(s.entered).toMatchObject({ type: 'session:entered', characterId: CHAR })
    return { h, client, s }
  }

  /** flush 없이 엔트리만 해제한다 — 쓰기는 SaveEngine pending에 남고 Mongo는 그대로다. */
  async function release(session: Session): Promise<void> {
    await closeAndWaitForRelease(session.h, session.client, CHAR, ROOM)
  }

  /** 앱 1 — 단검·보따리를 줍고 flush해 저장소에 미착용 단검·빈 보따리를 남긴다. */
  async function seedStoredDaggerAndBag(): Promise<{ daggerId: string; bagId: string }> {
    const first = await startAndEnter(floorDaggerAndBag())
    const daggerId = await pickUp(first, DAGGER)
    const bagId = await pickUp(first, BAG)
    await closeAndFlush(first)
    expect((await storedBag()).contains).toEqual([])
    expect(await repos.objects.findById(daggerId)).toMatchObject({ name: DAGGER })
    return { daggerId, bagId }
  }

  /** flush 전 넣기 → 재진입. 저장소의 단검 문서·빈 보따리보다 pending 툼스톤·보따리 upsert가 이긴다. */
  async function putThenReenter(
    first: Session,
    url: string,
    ids: { daggerId: string; bagId: string },
  ): Promise<Session> {
    const { daggerId, bagId } = ids
    send(first, { type: 'item:put', objectId: daggerId, containerObjectId: bagId, id: 'p1' })
    expect(await nextOfType(first.s.reader, 'item:put')).toMatchObject({ items: [DAGGER] })
    await release(first)
    expect(pendingObject(first.h, daggerId)).toEqual({ _id: daggerId, deleted: true })
    expect(pendingObject(first.h, bagId)).toMatchObject({
      _id: bagId,
      contains: [{ name: DAGGER }],
    })
    expect(await repos.objects.findById(daggerId)).toMatchObject({ name: DAGGER })
    expect((await storedBag()).contains).toEqual([])

    const second = await reenter(first.h, url)
    expect(snapshotIds(second.s.inventory)).toEqual([bagId])
    expect(liveBagContents(second.h, bagId)).toEqual([DAGGER])
    return second
  }

  /** flush 전 꺼내기 → 재진입. 새 `_id` upsert와 비워진 보따리 upsert가 합성된다. 새 `_id`를 돌려준다. */
  async function takeThenReenter(
    second: Session,
    url: string,
    bagId: string,
  ): Promise<{ third: Session; takenId: string }> {
    send(second, { type: 'item:take', containerObjectId: bagId, target: DAGGER, id: 't1' })
    const takenId = (await nextOfType(second.s.reader, 'inventory:added')).item.id
    await release(second)
    expect(pendingObject(second.h, takenId)).toMatchObject({ _id: takenId, name: DAGGER })
    expect(pendingObject(second.h, bagId)).toMatchObject({ _id: bagId, contains: [] })
    expect(await repos.objects.findById(takenId)).toBeNull()

    const third = await reenter(second.h, url)
    expect([...snapshotIds(third.s.inventory)].sort()).toEqual([bagId, takenId].sort())
    expect(liveBagContents(third.h, bagId)).toEqual([])
    return { third, takenId }
  }

  it('flush 없이 같은 앱에 재로그인해도 넣기·꺼내기·버리기 pending이 저장소 위에 합성된다', async () => {
    const ids = await seedStoredDaggerAndBag()
    const { daggerId, bagId } = ids
    const room = makeRoom({ roomId: ROOM, name: '창고', items: [] })
    const h = buildMongoSocketApp(repos, [room], ACCOUNTS, { warn: vi.fn(), error: vi.fn() })
    apps.push(h)
    const url = await listen(h)
    const first = await reenter(h, url)
    expect([...snapshotIds(first.s.inventory)].sort()).toEqual([bagId, daggerId].sort())

    const second = await putThenReenter(first, url, ids)
    const { third, takenId } = await takeThenReenter(second, url, bagId)

    // flush 전 버리기 → 재진입 — 아직 저장된 적 없는 꺼낸 문서도 pending 툼스톤으로 빠진다.
    send(third, { type: 'item:drop', objectId: takenId, id: 'd1' })
    expect(await nextOfType(third.s.reader, 'item:dropped')).toMatchObject({ items: [DAGGER] })
    await release(third)
    expect(pendingObject(h, takenId)).toEqual({ _id: takenId, deleted: true })
    const fourth = await reenter(h, url)
    expect(snapshotIds(fourth.s.inventory)).toEqual([bagId])
    expect(liveBagContents(h, bagId)).toEqual([])
    // 이 앱은 한 번도 flush하지 않았다 — 저장소는 앱 1의 상태 그대로다.
    expect(await repos.objects.findById(daggerId)).toMatchObject({ name: DAGGER })
    expect((await storedBag()).contains).toEqual([])
  })

  it('넣은 물건은 컨테이너 내용물로, 꺼낸 물건은 새 `_id`로, 버린 물건은 삭제된 채 재로그인에 남는다', async () => {
    const { daggerId, bagId } = await pickUpAndPut()
    const takenId = await reloginAndTake(daggerId, bagId)
    await reloginAndDrop(takenId, bagId)

    // 4단계 — 버린 물건 문서는 툼스톤 flush로 삭제됐고, 재로그인 스냅샷에는 보따리만 남는다.
    expect(await repos.objects.findById(takenId)).toBeNull()
    const fourth = await startAndEnter()
    expect(snapshotIds(fourth.s.inventory)).toEqual([bagId])
  })
})
