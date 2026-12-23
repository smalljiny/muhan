import { describe, it, expect, vi } from 'vitest'
import {
  SPELL_NO,
  type Character,
  type ClientCommand,
  type ItemInstance,
  type ObjectInstance,
  type ServerEvent,
} from 'shared'
import {
  ARENA,
  REVIVE,
  START_TICK,
  expectAllSentWireValid,
  only,
  player,
  useTrackedHarness,
  type HarnessOptions,
  type LiveWorldHarness,
} from './creatureTickLiveWorld.testutil.js'
import { CONTAINER, MONEY } from '../items/taxonomy.js'
import { OCONTN } from '../world/hexFlags.js'
import { RDUMPR } from '../world/roomFlags.js'
import { NO_FLAGS, flagsHex, makeItem, roomFlags } from '../world/roomFixtures.testutil.js'
import { buildGameCommandDeps } from './commandRegistryDeps.js'
import { createConnectionContext, type ConnectionContext } from './connection.js'
import { assembleRoomChannelPort } from './liveWorldWiring.js'
import { createPermissivePermissionAdapter } from './permissivePermissionAdapter.js'
import { createCommandRegistry, dispatch } from './router.js'
import { createSessionRegistry } from './sessionRegistry.js'

/**
 * 버리기·컨테이너·`모두` 라이브 통합 테스트(#224 Story 14, 스펙 §3.5) — 명령 deps를 plugin과 같은
 * `buildGameCommandDeps`로, 방 채널을 plugin과 같은 `assembleRoomChannelPort`로 라우터 레지스트리에 연결해
 * 줍기 → 넣기 → 꺼내기 → 버리기 → 다른 플레이어 줍기, `냥` 버리기 → 줍기, `모두` 버리기 → `모두` 줍기,
 * 제물 방, 바닥 컨테이너, `모두` 넣기·꺼내기, 투명 행위자 관찰 필터를 관통한다(조립은
 * `invisibleNameMasking.integration.test.ts`의 `buildWorld` 선례). 굴림이 필요 없어 주사위 mock은 두지 않는다.
 *
 * 관측: 본인 이벤트는 `dispatch` 반환, 관찰자 통지·방 뷰는 wiring transport spy(`h.send`), 저장 마킹은 묶음
 * `markDirty` spy(`h.markDirty` — 소유 문서 upsert·캐릭터)와 `markDirtyRelocating` spy(`h.markDirtyRelocating` —
 * 툼스톤·내용물이 빠지는 컨테이너). 툼스톤 영속은 Mongo 판(`itemDropContainer.save.integration.test.ts`)이 실제
 * 삭제로 본다.
 */

const A = 'char-a'
const B = 'char-b'
const D = 'char-d'
const A_NAME = '갑돌'
const B_NAME = '을순'
const D_NAME = '감지자'
const START_GOLD = 100
const LONG = START_TICK + 600
const DAGGER = '단검'
const BAG = '보따리'
const DAGGER_FLOOR_ID = `${ARENA}:i-dagger`
const BAG_FLOOR_ID = `${ARENA}:i-bag`

/** 방 바닥 일반 아이템. */
function floorItem(instanceId: string, name: string): ItemInstance {
  return makeItem(instanceId, name, NO_FLAGS, [], { type: 1, weight: 2, value: 30 })
}

/** 방 바닥 컨테이너(OCONTN, 용량 5). 내용물 배열은 인스턴스마다 새로 만든다(#225). */
function floorBag(contains: ItemInstance[] = []): ItemInstance {
  return makeItem(BAG_FLOOR_ID, BAG, flagsHex(OCONTN), contains, {
    type: CONTAINER,
    weight: 1,
    shotsmax: 5,
    shotscur: contains.length,
  })
}

interface World {
  readonly h: LiveWorldHarness
  run(actorId: string, command: ClientCommand): readonly ServerEvent[]
}

interface WorldOptions {
  readonly seeds: readonly Character[]
  readonly arenaFlags?: HarnessOptions['arenaFlags']
}

/** A·B(·D)를 입장·세션 등록하고 plugin과 같은 조립으로 레지스트리를 만든다(가짜 소켓 = characterId). */
async function buildWorld(options: WorldOptions): Promise<World> {
  const h = harness({ seeds: options.seeds, arenaFlags: options.arenaFlags })
  const sessionRegistry = createSessionRegistry()
  const socketByCtx = new Map<ConnectionContext, string>()
  for (const seed of options.seeds) {
    await h.enter(seed._id)
    const ctx = createConnectionContext()
    sessionRegistry.register(seed._id, `acct-${seed._id}`, ctx, () => {})
    socketByCtx.set(ctx, seed._id)
  }
  const channelPort = assembleRoomChannelPort<string>({
    resolveRoom: h.wiring.resolveRoom,
    resolveRoomById: h.wiring.resolveRoomById,
    registry: sessionRegistry,
    resolveSocket: (connection) => socketByCtx.get(connection),
    safeSend: (socket, event) => {
      h.send(socket, event)
      return true
    },
    resolveActorFlags: h.wiring.getDeps.resolveActorFlags,
    logger: { error: vi.fn() },
  })
  const registry = createCommandRegistry(
    channelPort,
    buildGameCommandDeps(h.wiring, h.wiring.liveWorldBinding),
  )
  h.clearSent()
  return {
    h,
    run(actorId, command) {
      const result = dispatch(
        registry,
        command,
        { accountId: `acct-${actorId}`, characterId: actorId },
        createPermissivePermissionAdapter(),
      )
      expect(result.outcome).toBe('handled')
      return result.events
    },
  }
}

const harness = useTrackedHarness()

/** 기본 등장인물 A·B(같은 방, 소지금 START_GOLD). */
function seedsAB(): Character[] {
  return [
    player(A, A_NAME, ARENA, { gold: START_GOLD, lastSeenTick: START_TICK }),
    player(B, B_NAME, ARENA, { gold: START_GOLD, lastSeenTick: START_TICK }),
  ]
}

function typesOf(events: readonly ServerEvent[]): string[] {
  return events.map((e) => e.type)
}

/** 라이브 소지품(없으면 throw). */
function inventoryOf(h: LiveWorldHarness, id: string): readonly ObjectInstance[] {
  const live = h.liveRegistry.get(id)
  if (live === undefined) throw new Error(`라이브 엔트리 없음: ${id}`)
  return live.inventory
}

/** 소지품에서 `_id`로 찾는다(없으면 throw). */
function ownedById(h: LiveWorldHarness, ownerId: string, objectId: string): ObjectInstance {
  const found = inventoryOf(h, ownerId).find((o) => o._id === objectId)
  if (found === undefined) throw new Error(`소지품에 없음: ${objectId}`)
  return found
}

/** 반환 이벤트의 `inventory:added` 항목 id 목록(순서대로). */
function addedIds(events: readonly ServerEvent[]): string[] {
  return events.flatMap((e) => (e.type === 'inventory:added' ? [e.item.id] : []))
}

/**
 * objects 라우트 마킹 스냅샷 중 `id`의 마지막 것 — 일반 seam(`markDirty`)과 꼬리 이동 seam(`markDirtyRelocating`,
 * 내용물이 빠지는 컨테이너·툼스톤)을 호출 순서로 합쳐 본다.
 */
function lastObjectMark(h: LiveWorldHarness, id: string): unknown {
  const marks = [h.markDirty, h.markDirtyRelocating].flatMap((spy) =>
    spy.mock.calls.flatMap(([c, key, snapshot], i) =>
      c === 'objects' && key === id
        ? [{ order: spy.mock.invocationCallOrder[i] ?? 0, snapshot }]
        : [],
    ),
  )
  marks.sort((a, b) => a.order - b.order)
  return marks[marks.length - 1]?.snapshot
}

/** 단일 줍기 — `[item:got, inventory:added, world:room]`을 단언하고 새 소유 문서 `_id`를 돌려준다. */
function pickUp(world: World, actorId: string, command: ClientCommand): string {
  const events = world.run(actorId, command)
  expect(typesOf(events)).toEqual(['item:got', 'inventory:added', 'world:room'])
  const [id] = addedIds(events)
  if (id === undefined) throw new Error('inventory:added 없음')
  return id
}

/** 관찰자가 받은 `item:observed`의 action 목록(전송 순서). */
function observedActions(h: LiveWorldHarness, id: string): string[] {
  return h.eventsFor(id).flatMap((e) => (e.type === 'item:observed' ? [e.action] : []))
}

/** 방 바닥 instanceId 목록. */
function floorIds(h: LiveWorldHarness): string[] {
  return h.arena.items.map((i) => i.instanceId)
}

/** A가 바닥 단검·보따리를 차례로 줍고 두 `_id`를 돌려준다. 관찰 통지는 지운다. */
function pickUpDaggerAndBag(world: World): { daggerId: string; bagId: string } {
  world.h.arena.items.push(floorItem(DAGGER_FLOOR_ID, DAGGER), floorBag())
  const daggerId = pickUp(world, A, { type: 'item:get', target: DAGGER, id: 'g1' })
  const bagId = pickUp(world, A, { type: 'item:get', target: BAG, id: 'g2' })
  expect(floorIds(world.h)).toEqual([])
  world.h.clearSent()
  return { daggerId, bagId }
}

describe('시나리오 A — 줍기 → 소지 컨테이너 넣기 → 꺼내기 → 버리기 → 다른 플레이어 줍기', () => {
  it('각 단계 이벤트 순서·라이브 상태·저장 마킹·관찰 통지가 맞다', async () => {
    const world = await buildWorld({ seeds: seedsAB() })
    const { h } = world
    const { daggerId, bagId } = pickUpDaggerAndBag(world)

    // 넣기 — 본인 [inventory:removed → item:put], 관찰자 item:observed{put}만(world:room 없음).
    const put = world.run(A, { type: 'item:put', objectId: daggerId, containerObjectId: bagId })
    expect(put).toEqual([
      { type: 'inventory:removed', ids: [daggerId] },
      { type: 'item:put', items: [DAGGER], containerName: BAG, destroyed: [] },
    ])
    expect(inventoryOf(h, A).map((o) => o._id)).toEqual([bagId])
    expect(ownedById(h, A, bagId)).toMatchObject({ shotscur: 1, contains: [{ name: DAGGER }] })
    expect(lastObjectMark(h, bagId)).toMatchObject({ _id: bagId, contains: [{ name: DAGGER }] })
    expect(h.eventsFor(B)).toEqual([
      {
        type: 'item:observed',
        actor: { characterId: A, name: A_NAME },
        action: 'put',
        itemNames: [DAGGER],
        containerName: BAG,
        amount: null,
        wearflag: null,
      },
    ])

    const takenId = takeDaggerFromOwnedBag(world, bagId, daggerId)
    dropAndPickUpByB(world, takenId)
    expectAllSentWireValid(h)
  })
})

/** 시나리오 A 꺼내기 단계 — 새 `_id`로 소지품에 돌아오고 컨테이너가 빈다. 새 `_id`를 돌려준다. */
function takeDaggerFromOwnedBag(world: World, bagId: string, oldId: string): string {
  const { h } = world
  h.clearSent()
  const taken = world.run(A, { type: 'item:take', containerObjectId: bagId, target: DAGGER })
  expect(typesOf(taken)).toEqual(['item:taken', 'inventory:added'])
  expect(taken[0]).toEqual({ type: 'item:taken', items: [DAGGER], containerName: BAG, gold: null })
  const [takenId] = addedIds(taken)
  if (takenId === undefined) throw new Error('inventory:added 없음')
  expect(takenId).not.toBe(oldId)
  expect(ownedById(h, A, bagId)).toMatchObject({ shotscur: 0, contains: [] })
  expect(ownedById(h, A, takenId).name).toBe(DAGGER)
  expect(lastObjectMark(h, takenId)).toMatchObject({ _id: takenId, name: DAGGER })
  expect(lastObjectMark(h, bagId)).toMatchObject({ _id: bagId, contains: [] })
  expect(observedActions(h, B)).toEqual(['take'])
  expect(typesOf(h.eventsFor(B))).toEqual(['item:observed'])
  return takenId
}

/** 시나리오 A 버리기·줍기 단계 — 바닥 `drop:<id>`로 놓인 물건을 B가 instanceId로 줍는다. */
function dropAndPickUpByB(world: World, objectId: string): void {
  const { h } = world
  h.clearSent()
  const dropped = world.run(A, { type: 'item:drop', objectId })
  expect(typesOf(dropped)).toEqual(['inventory:removed', 'item:dropped', 'world:room'])
  expect(dropped[0]).toEqual({ type: 'inventory:removed', ids: [objectId] })
  expect(dropped[1]).toEqual({
    type: 'item:dropped',
    items: [DAGGER],
    sacrificed: false,
    all: false,
  })
  expect(floorIds(h)).toEqual([`drop:${objectId}`])
  const ownView = only(dropped, 'world:room')
  expect(ownView.items.map((i) => i.instanceId)).toEqual([`drop:${objectId}`])
  expect(inventoryOf(h, A).map((o) => o._id)).not.toContain(objectId)
  expect(typesOf(h.eventsFor(B))).toEqual(['item:observed', 'world:room'])
  expect(observedActions(h, B)).toEqual(['drop'])
  const bView = only(h.eventsFor(B), 'world:room')
  expect(bView.items.map((i) => i.instanceId)).toEqual([`drop:${objectId}`])

  h.clearSent()
  const pickedId = pickUp(world, B, { type: 'item:get', instanceId: `drop:${objectId}` })
  expect(ownedById(h, B, pickedId).name).toBe(DAGGER)
  expect(floorIds(h)).toEqual([])
  expect(typesOf(h.eventsFor(A))).toEqual(['item:observed', 'world:room'])
  expect(observedActions(h, A)).toEqual(['get'])
}

describe('시나리오 B — `냥` 버리기 → 다른 플레이어 줍기', () => {
  it('A 소지금이 줄고 바닥 금화를 B가 `<금액>냥`으로 주워 B 소지금이 는다', async () => {
    const world = await buildWorld({ seeds: seedsAB() })
    const { h } = world
    const amount = 30

    const dropped = world.run(A, { type: 'item:dropGold', amount, id: 'dg1' })
    expect(typesOf(dropped)).toEqual(['item:droppedGold', 'character:stats', 'world:room'])
    expect(dropped[0]).toEqual({ type: 'item:droppedGold', amount, gold: START_GOLD - amount })
    expect(h.live(A).gold).toBe(START_GOLD - amount)
    expect(h.lastSaved(A)?.gold).toBe(START_GOLD - amount)
    expect(h.arena.items.map((i) => i.name)).toEqual([`${amount}냥`])
    expect(h.arena.items[0]?.instanceId).toMatch(/^drop:[0-9a-f]{24}$/)
    expect(typesOf(h.eventsFor(B))).toEqual(['item:observed', 'world:room'])
    expect(only(h.eventsFor(B), 'item:observed')).toEqual({
      type: 'item:observed',
      actor: { characterId: A, name: A_NAME },
      action: 'drop',
      itemNames: [],
      containerName: null,
      amount,
      wearflag: null,
    })

    h.clearSent()
    const got = world.run(B, { type: 'item:get', target: `${amount}냥`, id: 'g1' })
    expect(typesOf(got)).toEqual(['item:gotGold', 'character:stats', 'world:room'])
    expect(h.live(B).gold).toBe(START_GOLD + amount)
    expect(h.live(A).gold).toBe(START_GOLD - amount)
    expect(h.arena.items).toEqual([])
    expect(observedActions(h, A)).toEqual(['get'])
    expectAllSentWireValid(h)
  })
})

const TRIO = ['단검', '사과', '횃불'] as const

describe('시나리오 C — `모두` 버리기 → 다른 플레이어 `모두` 줍기', () => {
  it('A의 세 물건이 바닥을 거쳐 B 소지품으로 가고 방 바닥이 빈다', async () => {
    const world = await buildWorld({ seeds: seedsAB() })
    const { h } = world
    h.arena.items.push(...TRIO.map((name, i) => floorItem(`${ARENA}:i-${i}`, name)))
    const gotA = world.run(A, { type: 'item:get', all: true, id: 'ga' })
    expect(typesOf(gotA)).toEqual([
      'item:gotAll',
      'inventory:added',
      'inventory:added',
      'inventory:added',
      'world:room',
    ])
    const aIds = addedIds(gotA)
    h.clearSent()

    const dropped = world.run(A, { type: 'item:drop', all: true, id: 'da' })
    expect(typesOf(dropped)).toEqual(['inventory:removed', 'item:dropped', 'world:room'])
    const removed = only(dropped, 'inventory:removed')
    expect([...removed.ids].sort()).toEqual([...aIds].sort())
    const result = only(dropped, 'item:dropped')
    expect(result).toMatchObject({ sacrificed: false, all: true })
    expect([...result.items].sort()).toEqual([...TRIO].sort())
    expect(inventoryOf(h, A)).toEqual([])
    expect([...floorIds(h)].sort()).toEqual(aIds.map((id) => `drop:${id}`).sort())
    // 순서 계약 — 소지품 순서(`compareInventoryOrder`) 그대로 하나씩 지우고 바닥의 이름 순서 자리에 넣는다.
    expect(removed.ids).toEqual(aIds)
    expect(result.items).toEqual([...TRIO])
    expect(floorIds(h)).toEqual(aIds.map((id) => `drop:${id}`))
    expect(typesOf(h.eventsFor(B))).toEqual(['item:observed', 'world:room'])
    expect(observedActions(h, B)).toEqual(['drop'])

    h.clearSent()
    const gotB = world.run(B, { type: 'item:get', all: true, id: 'gb' })
    expect(typesOf(gotB)[0]).toBe('item:gotAll')
    expect(typesOf(gotB)).toEqual([
      'item:gotAll',
      'inventory:added',
      'inventory:added',
      'inventory:added',
      'world:room',
    ])
    const gotAll = only(gotB, 'item:gotAll')
    // 바닥 순서 그대로 줍는다.
    expect(gotAll.items).toEqual([...TRIO])
    expect(gotAll.items).toHaveLength(3)
    expect([...gotAll.items].sort()).toEqual([...TRIO].sort())
    expect(gotAll.gold).toBeNull()
    expect(addedIds(gotB)).toHaveLength(3)
    expect(
      inventoryOf(h, B)
        .map((o) => o.name)
        .sort(),
    ).toEqual([...TRIO].sort())
    expect(h.arena.items).toEqual([])
    const ownView = only(gotB, 'world:room')
    expect(ownView.items).toEqual([])
    expect(observedActions(h, A)).toEqual(['get'])
    expectAllSentWireValid(h)
  })
})

describe('제물 방(RDUMPR) 버리기', () => {
  it('물건이 바닥에 남지 않고 금화+10·경험치+2, 관찰자는 world:room 없이 item:observed만 받는다', async () => {
    const world = await buildWorld({ seeds: seedsAB(), arenaFlags: roomFlags(RDUMPR) })
    const { h } = world
    h.arena.items.push(floorItem(DAGGER_FLOOR_ID, DAGGER))
    const daggerId = pickUp(world, A, { type: 'item:get', target: DAGGER, id: 'g1' })
    const startExp = h.live(A).experience
    h.clearSent()

    const dropped = world.run(A, { type: 'item:drop', target: DAGGER, id: 'd1' })

    expect(typesOf(dropped)).toEqual(['inventory:removed', 'item:dropped', 'character:stats'])
    expect(dropped[1]).toEqual({
      type: 'item:dropped',
      items: [DAGGER],
      sacrificed: true,
      all: false,
    })
    expect(only(dropped, 'character:stats').gold).toBe(START_GOLD + 10)
    expect(h.live(A).gold).toBe(START_GOLD + 10)
    expect(h.live(A).experience).toBe(startExp + 2)
    expect(h.lastSaved(A)?.gold).toBe(START_GOLD + 10)
    expect(inventoryOf(h, A).map((o) => o._id)).not.toContain(daggerId)
    expect(h.arena.items).toEqual([])
    expect(typesOf(h.eventsFor(B))).toEqual(['item:observed'])
    expect(observedActions(h, B)).toEqual(['drop'])
    expectAllSentWireValid(h)
  })
})

describe('바닥 컨테이너 넣기 → 꺼내기', () => {
  it('바닥 보따리에 `drop:<id>`로 들어가고 꺼내면 새 `_id`로 돌아오며 world:room은 보내지 않는다', async () => {
    const world = await buildWorld({ seeds: seedsAB() })
    const { h } = world
    h.arena.items.push(floorItem(DAGGER_FLOOR_ID, DAGGER))
    const daggerId = pickUp(world, A, { type: 'item:get', target: DAGGER, id: 'g1' })
    const bag = floorBag()
    h.arena.items.push(bag)
    h.clearSent()
    h.markDirty.mockClear()

    const put = world.run(A, {
      type: 'item:put',
      target: DAGGER,
      containerInstanceId: BAG_FLOOR_ID,
    })
    expect(typesOf(put)).toEqual(['inventory:removed', 'item:put'])
    expect(inventoryOf(h, A)).toEqual([])
    expect(bag.contains.map((i) => i.instanceId)).toEqual([`drop:${daggerId}`])
    expect(bag.shotscur).toBe(1)
    expect(typesOf(h.eventsFor(B))).toEqual(['item:observed'])
    // 바닥은 비영속이라 넣기는 upsert 마킹이 없다(툼스톤은 꼬리 이동 seam — Mongo 판이 본다).
    expect(h.markDirty).not.toHaveBeenCalled()

    h.clearSent()
    const taken = world.run(A, { type: 'item:take', target: DAGGER, containerTarget: BAG })
    expect(typesOf(taken)).toEqual(['item:taken', 'inventory:added'])
    const [takenId] = addedIds(taken)
    expect(takenId).toBeDefined()
    expect(takenId).not.toBe(daggerId)
    expect(bag.contains).toEqual([])
    expect(bag.shotscur).toBe(0)
    expect(inventoryOf(h, A).map((o) => o._id)).toEqual([takenId])
    expect(lastObjectMark(h, takenId ?? '')).toMatchObject({ name: DAGGER })
    expect(typesOf(h.eventsFor(B))).toEqual(['item:observed'])
    expect(observedActions(h, B)).toEqual(['take'])
    expectAllSentWireValid(h)
  })
})

describe('`모두` 넣기 → `모두` 꺼내기(금화 포함)', () => {
  it('소지 보따리에 두 물건을 모두 넣고, 금화가 든 보따리에서 모두 꺼내면 소지금이 는다', async () => {
    const world = await buildWorld({ seeds: seedsAB() })
    const { h } = world
    h.arena.items.push(floorItem(`${ARENA}:i-0`, '사과'), floorItem(`${ARENA}:i-1`, '횃불'))
    const appleId = pickUp(world, A, { type: 'item:get', target: '사과' })
    const torchId = pickUp(world, A, { type: 'item:get', target: '횃불' })
    const coin = makeItem(`${ARENA}:i-coin`, '40냥', NO_FLAGS, [], { type: MONEY, value: 40 })
    h.arena.items.push(floorBag([coin]))
    const bagId = pickUp(world, A, { type: 'item:get', target: BAG })
    h.clearSent()

    const put = world.run(A, { type: 'item:put', all: true, containerObjectId: bagId })
    expect(typesOf(put)).toEqual(['inventory:removed', 'item:put'])
    expect([...only(put, 'inventory:removed').ids].sort()).toEqual([appleId, torchId].sort())
    expect(inventoryOf(h, A).map((o) => o._id)).toEqual([bagId])
    expect(ownedById(h, A, bagId).contains).toHaveLength(3)
    expect(lastObjectMark(h, bagId)).toMatchObject({ shotscur: 3 })
    expect(observedActions(h, B)).toEqual(['put'])

    h.clearSent()
    const taken = world.run(A, { type: 'item:take', all: true, containerObjectId: bagId })
    expect(typesOf(taken)).toEqual([
      'item:taken',
      'inventory:added',
      'inventory:added',
      'character:stats',
    ])
    const result = only(taken, 'item:taken')
    expect([...result.items].sort()).toEqual(['사과', '횃불'].sort())
    expect(result.gold).toBe(START_GOLD + 40)
    expect(h.live(A).gold).toBe(START_GOLD + 40)
    expect(ownedById(h, A, bagId)).toMatchObject({ shotscur: 0, contains: [] })
    expect(inventoryOf(h, A)).toHaveLength(3)
    expect(lastObjectMark(h, bagId)).toMatchObject({ shotscur: 0, contains: [] })
    expect(observedActions(h, B)).toEqual(['take'])
    expectAllSentWireValid(h)
  })
})

describe('투명 행위자 관찰 필터(#259) — 버리기', () => {
  it('투명 A가 버리면 B는 item:observed 없이 world:room만, 은둔감지 D는 A 이름의 통지를 받는다', async () => {
    const invisible = { [String(SPELL_NO.SINVIS)]: { until: LONG } }
    const detecting = { [String(SPELL_NO.SDINVI)]: { until: LONG } }
    const world = await buildWorld({
      seeds: [
        player(A, A_NAME, ARENA, { buffs: invisible, lastSeenTick: START_TICK }),
        player(B, B_NAME, ARENA, { lastSeenTick: START_TICK }),
        player(D, D_NAME, ARENA, { buffs: detecting, lastSeenTick: START_TICK }),
      ],
    })
    const { h } = world
    h.arena.items.push(floorItem(DAGGER_FLOOR_ID, DAGGER))
    const daggerId = pickUp(world, A, { type: 'item:get', target: DAGGER })
    h.clearSent()

    world.run(A, { type: 'item:drop', objectId: daggerId })

    expect(typesOf(h.eventsFor(B))).toEqual(['world:room'])
    const wireB = JSON.stringify(h.eventsFor(B))
    expect(wireB).not.toContain(A_NAME)
    expect(wireB).not.toContain(`"${A}"`)
    expect(typesOf(h.eventsFor(D))).toEqual(['item:observed', 'world:room'])
    expect(only(h.eventsFor(D), 'item:observed')).toMatchObject({
      actor: { characterId: A, name: A_NAME },
      action: 'drop',
      itemNames: [DAGGER],
    })
    expect(h.logger.error).not.toHaveBeenCalled()
    expectAllSentWireValid(h)
  })
})

describe('바닥 보따리 — A `모두` 넣기 → B `모두` 꺼내기', () => {
  it('B가 이름 필터·전체로 차례로 꺼내면 contains·shotscur가 매 단계 맞고 영속 마킹은 새 문서뿐이다', async () => {
    const world = await buildWorld({ seeds: seedsAB() })
    const { h } = world
    h.arena.items.push(floorItem(DAGGER_FLOOR_ID, DAGGER), floorItem(`${ARENA}:i-apple`, '사과'))
    const daggerId = pickUp(world, A, { type: 'item:get', target: DAGGER })
    const appleId = pickUp(world, A, { type: 'item:get', target: '사과' })
    const bag = floorBag()
    h.arena.items.push(bag)

    world.run(A, { type: 'item:put', all: true, containerInstanceId: BAG_FLOOR_ID })
    expect(inventoryOf(h, A)).toEqual([])
    expect(bag.contains.map((i) => i.instanceId)).toEqual([`drop:${daggerId}`, `drop:${appleId}`])
    expect(bag.shotscur).toBe(2)
    h.clearSent()
    h.markDirty.mockClear()
    h.markDirtyRelocating.mockClear()

    const some = world.run(B, {
      type: 'item:take',
      all: true,
      target: '사과',
      containerTarget: BAG,
    })
    expect(typesOf(some)).toEqual(['item:taken', 'inventory:added'])
    expect(only(some, 'item:taken')).toEqual({
      type: 'item:taken',
      items: ['사과'],
      containerName: BAG,
      gold: null,
    })
    expect(bag.contains.map((i) => i.instanceId)).toEqual([`drop:${daggerId}`])
    expect(bag.shotscur).toBe(1)

    const rest = world.run(B, { type: 'item:take', all: true, containerTarget: BAG })
    expect(typesOf(rest)).toEqual(['item:taken', 'inventory:added'])
    expect(only(rest, 'item:taken').items).toEqual([DAGGER])
    expect(bag.contains).toEqual([])
    expect(bag.shotscur).toBe(0)
    expect(h.arena.items).toEqual([bag])
    const bIds = [...addedIds(some), ...addedIds(rest)]
    expect(
      inventoryOf(h, B)
        .map((o) => o.name)
        .sort(),
    ).toEqual([DAGGER, '사과'].sort())
    // 바닥 보따리는 비영속이라 컨테이너 마킹이 없고, 새 소유 문서 upsert만 남는다.
    expect(h.markDirty.mock.calls.map(([c, id]) => `${c}:${id}`)).toEqual(
      bIds.map((id) => `objects:${id}`),
    )
    expect(h.markDirtyRelocating).not.toHaveBeenCalled()
    expect(observedActions(h, A)).toEqual(['take', 'take'])
    expectAllSentWireValid(h)
  })
})

describe('제물 방(RDUMPR) `모두` 버리기', () => {
  it('물건을 모두 없애고 물건마다 금화 10(경험치 없음), 관찰자는 world:room 없이 item:observed만 받는다', async () => {
    const world = await buildWorld({ seeds: seedsAB(), arenaFlags: roomFlags(RDUMPR) })
    const { h } = world
    h.arena.items.push(floorItem(DAGGER_FLOOR_ID, DAGGER), floorItem(`${ARENA}:i-apple`, '사과'))
    const daggerId = pickUp(world, A, { type: 'item:get', target: DAGGER })
    const appleId = pickUp(world, A, { type: 'item:get', target: '사과' })
    const startExp = h.live(A).experience
    h.clearSent()
    h.markDirtyRelocating.mockClear()

    const dropped = world.run(A, { type: 'item:drop', all: true, id: 'da' })

    expect(typesOf(dropped)).toEqual(['inventory:removed', 'item:dropped', 'character:stats'])
    expect(only(dropped, 'inventory:removed').ids).toEqual([daggerId, appleId])
    expect(only(dropped, 'item:dropped')).toEqual({
      type: 'item:dropped',
      items: [DAGGER, '사과'],
      sacrificed: true,
      all: true,
    })
    expect(only(dropped, 'character:stats').gold).toBe(START_GOLD + 20)
    expect(h.live(A).gold).toBe(START_GOLD + 20)
    expect(h.live(A).experience).toBe(startExp)
    expect(h.lastSaved(A)?.gold).toBe(START_GOLD + 20)
    expect(inventoryOf(h, A)).toEqual([])
    expect(h.arena.items).toEqual([])
    expect(h.markDirtyRelocating.mock.calls.map(([c, id, snapshot]) => [c, id, snapshot])).toEqual([
      ['objects', daggerId, { _id: daggerId, deleted: true }],
      ['objects', appleId, { _id: appleId, deleted: true }],
    ])
    expect(typesOf(h.eventsFor(B))).toEqual(['item:observed'])
    expect(only(h.eventsFor(B), 'item:observed')).toMatchObject({
      action: 'drop',
      itemNames: [DAGGER, '사과'],
    })
    expectAllSentWireValid(h)
  })
})

/**
 * 타인·다른 방 지목 격리 — 핸들러는 `resolveLiveScope`로 행위자 본인 소지품과 현재 방만 탐색하므로, B 소유
 * `_id`나 다른 방(부활 방) 바닥 instanceId를 보내도 대상 해석에서 `not-found` 계열로 거부된다. 거부는
 * `error{rule_rejected}` 1개이고 B 소지품·다른 방 바닥·A 소지품·저장 마킹·관찰 전송이 모두 그대로다.
 */
const FOREIGN_BAG_ID = `${REVIVE}:i-foreign-bag`

interface ForeignTargets {
  readonly appleId: string
  readonly aBagId: string
  readonly bBagId: string
}

/**
 * A는 사과와 빈 보따리, B는 단검이 든 보따리를 소지하고, 부활 방 바닥에 단검이 든 보따리를 둔다. 관측 기록은
 * 지운다. A에게도 보따리를 주는 것은 넣기 게이트 순서(컨테이너 → 물건)에서 물건 지목 게이트까지 닿게 하려는 것이다.
 */
function setUpForeignTargets(world: World): ForeignTargets {
  const { h } = world
  h.arena.items.push(floorItem(`${ARENA}:i-apple`, '사과'))
  const appleId = pickUp(world, A, { type: 'item:get', target: '사과' })
  h.arena.items.push({ ...floorBag(), instanceId: `${ARENA}:i-a-bag` })
  const aBagId = pickUp(world, A, { type: 'item:get', target: BAG })
  h.arena.items.push(floorItem(DAGGER_FLOOR_ID, DAGGER), floorBag())
  const bDaggerId = pickUp(world, B, { type: 'item:get', target: DAGGER })
  const bBagId = pickUp(world, B, { type: 'item:get', target: BAG })
  world.run(B, { type: 'item:put', objectId: bDaggerId, containerObjectId: bBagId })
  const foreignBag = makeItem(FOREIGN_BAG_ID, BAG, flagsHex(OCONTN), [], {
    type: CONTAINER,
    weight: 1,
    shotsmax: 5,
  })
  const foreignDagger = floorItem(`${REVIVE}:i-dagger`, DAGGER)
  h.revive.items.push({ ...foreignBag, contains: [foreignDagger], shotscur: 1 })
  h.clearSent()
  h.markDirty.mockClear()
  h.markDirtyRelocating.mockClear()
  return { appleId, aBagId, bBagId }
}

const NOT_CARRIED = '당신은 그런것을 갖고 있지 않습니다.'
const PUT_NO_CONTAINER = '그런 물건은 없습니다.'
const TAKE_NO_CONTAINER = '그런것은 보이지 않습니다.'

/** 거부 케이스 — 명령과 기대 문구. `targets`로 실제 id를 채운다. */
const FOREIGN_CASES: ReadonlyArray<
  readonly [string, (t: ForeignTargets) => ClientCommand, string]
> = [
  [
    '버리기 — B 소유 objectId',
    (t) => ({ type: 'item:drop', objectId: t.bBagId, id: 'x' }),
    NOT_CARRIED,
  ],
  [
    '넣기 — B 소유 objectId를 본인 컨테이너에',
    (t) => ({ type: 'item:put', objectId: t.bBagId, containerObjectId: t.aBagId, id: 'x' }),
    NOT_CARRIED,
  ],
  [
    '넣기 — 본인 물건을 B 소유 containerObjectId에',
    (t) => ({ type: 'item:put', objectId: t.appleId, containerObjectId: t.bBagId, id: 'x' }),
    PUT_NO_CONTAINER,
  ],
  [
    '`모두` 넣기 — B 소유 containerObjectId',
    (t) => ({ type: 'item:put', all: true, containerObjectId: t.bBagId, id: 'x' }),
    PUT_NO_CONTAINER,
  ],
  [
    '꺼내기 — B 소유 containerObjectId',
    (t) => ({ type: 'item:take', target: DAGGER, containerObjectId: t.bBagId, id: 'x' }),
    TAKE_NO_CONTAINER,
  ],
  [
    '`모두` 꺼내기 — B 소유 containerObjectId',
    (t) => ({ type: 'item:take', all: true, containerObjectId: t.bBagId, id: 'x' }),
    TAKE_NO_CONTAINER,
  ],
  [
    '넣기 — 다른 방 바닥 containerInstanceId',
    (t) => ({
      type: 'item:put',
      objectId: t.appleId,
      containerInstanceId: FOREIGN_BAG_ID,
      id: 'x',
    }),
    PUT_NO_CONTAINER,
  ],
  [
    '`모두` 넣기 — 다른 방 바닥 containerInstanceId',
    () => ({ type: 'item:put', all: true, containerInstanceId: FOREIGN_BAG_ID, id: 'x' }),
    PUT_NO_CONTAINER,
  ],
  [
    '꺼내기 — 다른 방 바닥 containerInstanceId',
    () => ({ type: 'item:take', target: DAGGER, containerInstanceId: FOREIGN_BAG_ID, id: 'x' }),
    TAKE_NO_CONTAINER,
  ],
  [
    '`모두` 꺼내기 — 다른 방 바닥 containerInstanceId',
    () => ({ type: 'item:take', all: true, containerInstanceId: FOREIGN_BAG_ID, id: 'x' }),
    TAKE_NO_CONTAINER,
  ],
]

describe('타인 소지품·다른 방 바닥 지목 격리', () => {
  it.each(FOREIGN_CASES)('%s → rule_rejected, 상태 불변', async (_label, build, message) => {
    const world = await buildWorld({ seeds: seedsAB() })
    const { h } = world
    const targets = setUpForeignTargets(world)
    const before = {
      a: structuredClone(inventoryOf(h, A)),
      b: structuredClone(inventoryOf(h, B)),
      arena: structuredClone(h.arena.items),
      revive: structuredClone(h.revive.items),
      aGold: h.live(A).gold,
    }

    const events = world.run(A, build(targets))

    expect(events).toEqual([{ type: 'error', code: 'rule_rejected', message, correlationId: 'x' }])
    expect(inventoryOf(h, B)).toEqual(before.b)
    expect(ownedById(h, B, targets.bBagId)).toMatchObject({
      shotscur: 1,
      contains: [{ name: DAGGER }],
    })
    expect(h.revive.items).toEqual(before.revive)
    expect(inventoryOf(h, A)).toEqual(before.a)
    expect(h.arena.items).toEqual(before.arena)
    expect(h.live(A).gold).toBe(before.aGold)
    expect(h.markDirty).not.toHaveBeenCalled()
    expect(h.markDirtyRelocating).not.toHaveBeenCalled()
    expect(h.allSent()).toEqual([])
  })
})
