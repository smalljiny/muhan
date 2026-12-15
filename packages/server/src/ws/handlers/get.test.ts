import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  objectSchema,
  serverEventSchema,
  type Character,
  type ClientCommand,
  type ItemInstance,
  type ObjectInstance,
  type RoomNode,
  type ServerEvent,
} from 'shared'
import {
  createLiveCharacterRegistry,
  type LiveCharacter,
} from '../../world/liveCharacterRegistry.js'
import {
  flagsHex,
  HIDDEN_FLAGS,
  makeCreature,
  makeItem,
  makeRoom,
  NO_FLAGS,
} from '../../world/roomFixtures.testutil.js'
import { MGUARD, OHIDDN, ONOTAK } from '../../world/hexFlags.js'
import { projectRoomView } from '../../world/roomView.js'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { pickupMoney } from '../../economy/moneyService.js'
import type { ActorContext } from '../actorContext.js'
import type { ChannelPort } from '../channelPort.js'
import type { PermissionPort } from '../permissionPort.js'
import type { SendToRoom } from '../roomBroadcast.js'
import { createCommandRegistry, dispatch, normalizeHandlerEvents } from '../router.js'
import { createGetHandler, type GetHandlerDeps } from './get.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { BAD_PAYLOAD_MESSAGE } from '../serverEvent.js'
import { createStealthRelease, type ReleaseStealth } from '../stealthRelease.js'
import type { BroadcastVisibility } from '../presenceBroadcaster.js'
import { distributeCreatureDeath } from '../../combat/deathDistribution.js'
import { createDamageLedger } from '../../combat/enmity.js'

/**
 * item:get 핸들러 스펙(spec §3.1·§3.3·§3.4) — 라이브 조회·방 조회·`resolveGet` 판정 결과를 상태 변경과
 * 전송으로 사상한다. 판정 게이트 자체의 세부(서수·가시성·경계값)는 `items/get.test.ts`가 담당하고, 여기서는
 * 각 outcome이 상태 변경·마킹·전송·반환으로 어떻게 나가는지만 본다.
 *
 * `pickupMoney`는 원 구현에 위임하는 spy로 감싼다(attack 테스트의 부분 mock 관례) — overflow 거부가 가산
 * 함수 **호출 전에** 끊기는지(D12·D14)를 호출 횟수로 확인한다.
 */

vi.mock('../../economy/moneyService.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../economy/moneyService.js')>()
  return { ...actual, pickupMoney: vi.fn(actual.pickupMoney) }
})

// 스탯 파생 실패 회귀 테스트용 — 기본은 원 구현에 위임하고, 한 테스트만 mockImplementationOnce로 던지게 한다.
vi.mock('../characterStatsEvent.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../characterStatsEvent.js')>()
  return { ...actual, characterStatsEvent: vi.fn(actual.characterStatsEvent) }
})

beforeEach(() => {
  vi.clearAllMocks()
})

// ── 픽스처 ──────────────────────────────────────────────────────────────────

const MONEY_TYPE = 10
const NOW = 100
const ACTOR_ID = 'char-1'
const actor: ActorContext = { accountId: 'acc-1', characterId: ACTOR_ID }

function makeChar(overrides: Partial<Character> = {}): Character {
  return {
    _id: ACTOR_ID,
    name: '무한도사',
    class: 1,
    race: 2,
    stats: [10, 10, 10, 10, 10],
    gold: 100,
    currentRoom: 1,
    level: 1,
    hpCurrent: 55,
    mpCurrent: 40,
    experience: 0,
    spells: new Array<number>(16).fill(0),
    realm: [0, 0, 0, 0],
    schemaVersion: 6,
    accountId: 'acc-1',
    status: 'active',
    alignment: 1,
    dailyUses: { fullHeal: { cur: 10, lastReset: 0 } },
    ...overrides,
  }
}

/** 템플릿 0 미러 금화(별칭 동전·돈·금, type 10). */
function makeCoin(instanceId: string, overrides: Partial<ItemInstance> = {}): ItemInstance {
  return {
    ...makeItem(instanceId, '37냥'),
    keys: ['동전', '돈', '금'],
    type: MONEY_TYPE,
    value: 37,
    ...overrides,
  }
}

/** 방 송신기에 넘긴 이벤트(또는 관찰자별 빌더)를 `recipientId` 기준으로 푼다. 기본 수신자는 관찰자 char-2다. */
function eventFor(
  event: Parameters<SendToRoom>[1] | undefined,
  recipientId = 'char-2',
): ServerEvent | undefined {
  return typeof event === 'function' ? event(recipientId) : event
}

/** 행위자 본인 기준·숨은 점유자 없음 — 본인 반환 world:room 기대값의 가시성. */
const ACTOR_VIEW = { observerId: ACTOR_ID, resolveActorFlags: () => '' } as const

function makeDeps(options: {
  character?: Character
  inventory?: readonly ObjectInstance[]
  room?: RoomNode
  name?: string | undefined
  hidden?: readonly string[]
}) {
  const registry = createLiveCharacterRegistry()
  if (options.character !== undefined) {
    const live: LiveCharacter = { character: options.character, inventory: options.inventory ?? [] }
    registry.register(live)
  }
  const markCharacterDirty = vi.fn((_id: string, _character: Character) => {})
  const sendToRoom = vi.fn<SendToRoom>()
  const hidden = new Set(options.hidden ?? [])
  const resolveCharacterName = vi.fn((_id: string) =>
    'name' in options ? options.name : '무한도사',
  )
  const logger = { error: vi.fn() }
  const getSpy = vi.spyOn(registry, 'get')
  const registerSpy = vi.spyOn(registry, 'register')
  const markObjectDirty = vi.fn((_doc: ObjectInstance) => {})
  // 결정적 ObjectId 시퀀스 — 첫 값은 NEW_OBJECT_ID다.
  let seq = 0
  const newObjectId = vi.fn(() => {
    seq += 1
    return `65000000000000000000000${seq}`
  })
  // 실 해제 헬퍼를 같은 레지스트리·마킹으로 조립해 spy로 감싼다 — 해제가 라이브 문서에 반영되는지까지 본다(#247).
  const broadcastVisibility = vi.fn<BroadcastVisibility>()
  const releaseStealth = vi.fn<ReleaseStealth>(
    createStealthRelease({
      liveRegistry: registry,
      markCharacterDirty,
      resolveRoom: (_id: string) => options.room,
      presence: { broadcastVisibility },
    }),
  )
  const deps: GetHandlerDeps = {
    liveRegistry: registry,
    resolveRoom: (_id: string) => options.room,
    now: () => NOW,
    markCharacterDirty,
    markObjectDirty,
    newObjectId,
    resolveCharacterName,
    resolveActorFlags: (id: string) => (hidden.has(id) ? HIDDEN_FLAGS : ''),
    sendToRoom,
    releaseStealth,
    logger,
  }
  return {
    deps,
    releaseStealth,
    broadcastVisibility,
    registry,
    markCharacterDirty,
    markObjectDirty,
    newObjectId,
    sendToRoom,
    resolveCharacterName,
    logger,
    getSpy,
    registerSpy,
  }
}

/** `newObjectId` 시퀀스의 첫 값. */
const NEW_OBJECT_ID = '650000000000000000000001'

/** 방 바닥 일반 아이템(장검, type 1) — 모든 게이트를 통과하는 기본값. */
function makeSword(instanceId = 'i-sword', overrides: Partial<ItemInstance> = {}): ItemInstance {
  return { ...makeItem(instanceId, '장검'), type: 1, weight: 10, value: 200, ...overrides }
}

function run(deps: GetHandlerDeps, command: ClientCommand): readonly ServerEvent[] {
  return normalizeHandlerEvents(createGetHandler(deps)(command, actor))
}

// ── 성공 경로 ────────────────────────────────────────────────────────────────

describe('createGetHandler — 금화 줍기 성공', () => {
  it('서수로 고른 금화만 room.items에서 빠지고 나머지는 같은 순서로 남는다', () => {
    const sword = { ...makeItem('i-sword', '장검'), type: 1 }
    const first = makeCoin('i-coin-1')
    const second = makeCoin('i-coin-2')
    const room = makeRoom({ items: [sword, first, second] })
    const { deps } = makeDeps({ character: makeChar(), room })

    run(deps, { type: 'item:get', target: '동전', ordinal: 2 })

    expect(room.items).toHaveLength(2)
    expect(room.items[0]).toBe(sword)
    expect(room.items[1]).toBe(first)
    expect(room.items).not.toContain(second)
  })

  it('몬스터 사망 골드 드롭(gold 37)을 주우면 item:gotGold.amount가 37이다', () => {
    const dead = makeCreature('mon-37', '고블린', { gold: 37 })
    const room = makeRoom()
    const { drops } = distributeCreatureDeath(dead, room, createDamageLedger(), {})
    const roomWithDrop = makeRoom({ items: [...drops] })
    const { deps } = makeDeps({ character: makeChar(), room: roomWithDrop })

    const events = run(deps, { type: 'item:get', target: '돈' })

    expect(events[0]).toEqual({ type: 'item:gotGold', name: '37냥', amount: 37, gold: 137 })
    expect(roomWithDrop.items).toEqual([])
  })

  it('instanceId가 같은 금화 둘 중 서수로 고른 참조만 제거한다(id가 아닌 참조 동일성)', () => {
    const first = makeCoin('i-dup')
    const second = makeCoin('i-dup')
    const room = makeRoom({ items: [first, second] })
    const { deps } = makeDeps({ character: makeChar(), room })

    run(deps, { type: 'item:get', target: '동전', ordinal: 2 })

    expect(room.items).toHaveLength(1)
    expect(room.items[0]).toBe(first)
  })

  it('라이브 gold가 value만큼 늘고 마킹 스냅샷 gold와 같으며 마킹은 정확히 1회다', () => {
    const room = makeRoom({ items: [makeCoin('i-coin')] })
    const { deps, registry, markCharacterDirty } = makeDeps({ character: makeChar(), room })

    run(deps, { type: 'item:get', target: '동전' })

    const liveGold = registry.get(ACTOR_ID)?.character.gold
    expect(liveGold).toBe(137)
    expect(markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(markCharacterDirty.mock.calls[0]?.[0]).toBe(ACTOR_ID)
    expect(markCharacterDirty.mock.calls[0]?.[1].gold).toBe(liveGold)
  })

  it('가산은 pickupMoney에 템플릿 0 MONEY 디스크립터로 1회 위임한다(D14)', () => {
    const room = makeRoom({ items: [makeCoin('i-coin')] })
    const { deps } = makeDeps({ character: makeChar(), room })

    run(deps, { type: 'item:get', target: '동전' })

    expect(vi.mocked(pickupMoney)).toHaveBeenCalledTimes(1)
    expect(vi.mocked(pickupMoney)).toHaveBeenCalledWith(100, { objnum: 0, type: 10, value: 37 })
  })

  it('반환은 [item:gotGold, character:stats, world:room] 순서이고 스탯은 가산 뒤 금화를, world:room은 주운 금화 없이 싣는다', () => {
    const coin = makeCoin('i-coin')
    const other = { ...makeItem('i-sword', '장검'), type: 1 }
    const room = makeRoom({ items: [coin, other] })
    const { deps, resolveCharacterName } = makeDeps({ character: makeChar(), room })

    const events = run(deps, { type: 'item:get', target: '동전', id: 'g1' })

    expect(events).toHaveLength(3)
    expect(events.map((e) => e.type)).toEqual(['item:gotGold', 'character:stats', 'world:room'])
    const [gotGold, stats, room2] = events
    if (
      gotGold?.type !== 'item:gotGold' ||
      stats?.type !== 'character:stats' ||
      room2?.type !== 'world:room'
    ) {
      throw new Error('unexpected frames')
    }
    expect(gotGold).toEqual({ type: 'item:gotGold', name: '37냥', amount: 37, gold: 137 })
    // 스탯 스냅샷은 가산 **이후** 문서에서 만든다 — 패널 금화의 단일 출처가 item:gotGold와 일치해야 한다.
    expect(stats).toEqual(characterStatsEvent({ ...makeChar(), gold: 137 }, NOW))
    expect(stats.gold).toBe(gotGold.gold)
    expect(room2).toEqual({
      type: 'world:room',
      ...projectRoomView(room, resolveCharacterName, ACTOR_VIEW),
    })
    expect(room2.items.map((i) => i.instanceId)).toEqual(['i-sword'])
    for (const event of events) {
      expect(serverEventSchema.safeParse(event).success).toBe(true)
    }
  })

  it('관찰자에게 item:observed → world:room을 각 1회, 둘 다 본인을 제외해 보낸다', () => {
    const room = makeRoom({ items: [makeCoin('i-coin')] })
    const { deps, sendToRoom } = makeDeps({ character: makeChar(), room })

    run(deps, { type: 'item:get', target: '동전' })

    expect(sendToRoom).toHaveBeenCalledTimes(2)
    const [observedCall, roomCall] = sendToRoom.mock.calls
    expect(observedCall?.[0]).toBe(room)
    expect(observedCall?.[1]).toEqual({
      type: 'item:observed',
      actor: { characterId: ACTOR_ID, name: '무한도사' },
      action: 'get',
      itemNames: ['37냥'],
      containerName: null,
      amount: null,
      wearflag: null,
    })
    expect(observedCall?.[2]?.has(ACTOR_ID)).toBe(true)
    expect(roomCall?.[0]).toBe(room)
    expect(eventFor(roomCall?.[1])).toMatchObject({ type: 'world:room', items: [] })
    expect(roomCall?.[2]?.has(ACTOR_ID)).toBe(true)
    for (const call of sendToRoom.mock.calls) {
      expect(serverEventSchema.safeParse(eventFor(call[1])).success).toBe(true)
      // 스탯 스냅샷은 본인 전용이다 — 관찰자 브로드캐스트로 새지 않는다.
      expect(eventFor(call[1])).not.toMatchObject({ type: 'character:stats' })
    }
  })

  it('본인·관찰자 world:room은 각자 기준으로 숨은 점유자를 빼고 숨은 본인에게는 본인을 남긴다(#247)', () => {
    const room = makeRoom({
      items: [makeCoin('i-coin')],
      occupants: new Set([ACTOR_ID, 'char-2', 'char-3']),
    })
    const { deps, sendToRoom } = makeDeps({ character: makeChar(), room, hidden: ['char-3'] })

    const events = run(deps, { type: 'item:get', target: '동전' })

    const own = events[2]
    if (own?.type !== 'world:room') throw new Error('본인 world:room이 아니다')
    expect(own.occupants.map((o) => o.characterId)).toEqual([ACTOR_ID, 'char-2'])
    const build = sendToRoom.mock.calls[1]?.[1]
    const observerView = eventFor(build, 'char-2')
    const hiderView = eventFor(build, 'char-3')
    if (observerView?.type !== 'world:room' || hiderView?.type !== 'world:room') {
      throw new Error('관찰자 world:room이 아니다')
    }
    expect(observerView.occupants.map((o) => o.characterId)).toEqual([ACTOR_ID, 'char-2'])
    expect(hiderView.occupants.map((o) => o.characterId)).toEqual([ACTOR_ID, 'char-2', 'char-3'])
  })

  it('행위자 이름이 해석되지 않으면 item:observed만 생략하고 world:room과 본인 반환은 유지한다', () => {
    const room = makeRoom({ items: [makeCoin('i-coin')] })
    const { deps, sendToRoom } = makeDeps({ character: makeChar(), room, name: undefined })

    const events = run(deps, { type: 'item:get', target: '동전' })

    expect(sendToRoom).toHaveBeenCalledTimes(1)
    expect(eventFor(sendToRoom.mock.calls[0]?.[1])).toMatchObject({ type: 'world:room' })
    expect(sendToRoom.mock.calls[0]?.[2]?.has(ACTOR_ID)).toBe(true)
    expect(events.map((e) => e.type)).toEqual(['item:gotGold', 'character:stats', 'world:room'])
  })

  it('관찰자 통지가 던져도 world:room 관찰자 전송과 본인 반환은 진행되고 오류를 로그한다', () => {
    const room = makeRoom({ items: [makeCoin('i-coin')] })
    const { deps, sendToRoom, logger } = makeDeps({ character: makeChar(), room })
    sendToRoom.mockImplementationOnce(() => {
      throw new Error('boom')
    })

    const events = run(deps, { type: 'item:get', target: '동전' })

    expect(sendToRoom).toHaveBeenCalledTimes(2)
    expect(eventFor(sendToRoom.mock.calls[1]?.[1])).toMatchObject({ type: 'world:room' })
    expect(logger.error).toHaveBeenCalledTimes(1)
    expect(events.map((e) => e.type)).toEqual(['item:gotGold', 'character:stats', 'world:room'])
  })

  it('라이브 엔트리 교체가 inventory를 같은 원소·순서로 보존한다(MONEY는 인벤에 들어가지 않음)', () => {
    const inventory = [makeObjectInstance({ _id: 'obj-a' }), makeObjectInstance({ _id: 'obj-b' })]
    const room = makeRoom({ items: [makeCoin('i-coin')] })
    const { deps, registry } = makeDeps({ character: makeChar(), inventory, room })

    run(deps, { type: 'item:get', target: '동전' })

    const after = registry.get(ACTOR_ID)?.inventory
    expect(after).toHaveLength(2)
    expect(after?.[0]).toBe(inventory[0])
    expect(after?.[1]).toBe(inventory[1])
  })
})

// ── 일반 아이템 줍기 ─────────────────────────────────────────────────────────

describe('createGetHandler — 일반 아이템 줍기 성공', () => {
  /** 기존 id(`5-old`·`seed-book`) 사이로 새 ObjectId가 정렬 삽입되는 인벤. */
  function sortedInventory(): ObjectInstance[] {
    return [makeObjectInstance({ _id: '5-old' }), makeObjectInstance({ _id: 'seed-book' })]
  }

  it('참조로 방에서 빼고 소유 문서를 인벤 _id 정렬 위치에 넣는다', () => {
    const coin = makeCoin('i-coin')
    const sword = makeSword()
    const room = makeRoom({ items: [coin, sword] })
    const inventory = sortedInventory()
    const { deps, registry } = makeDeps({ character: makeChar(), inventory, room })

    run(deps, { type: 'item:get', target: '장검' })

    expect(room.items).toHaveLength(1)
    expect(room.items[0]).toBe(coin)
    const after = registry.get(ACTOR_ID)?.inventory ?? []
    expect(after.map((o) => o._id)).toEqual(['5-old', NEW_OBJECT_ID, 'seed-book'])
    expect(after[0]).toBe(inventory[0])
    expect(after[2]).toBe(inventory[1])
    expect(after[1]).toMatchObject({
      _id: NEW_OBJECT_ID,
      owner: { type: 'character', id: ACTOR_ID },
      slot: null,
      equipped: false,
      schemaVersion: 2,
      name: '장검',
      type: 1,
      weight: 10,
      value: 200,
    })
    expect(objectSchema.safeParse(after[1]).success).toBe(true)
    // 입력 인벤 배열은 변형하지 않는다(새 배열로 교체).
    expect(inventory.map((o) => o._id)).toEqual(['5-old', 'seed-book'])
  })

  it('소유 문서에 오라클 플래그 전이를 적용한다(OHIDDN 해제)', () => {
    const room = makeRoom({ items: [makeSword('i-sword', { flags: flagsHex(OHIDDN) })] })
    const { deps, registry } = makeDeps({ character: makeChar(), room })

    run(deps, { type: 'item:get', target: '장검' })

    expect(registry.get(ACTOR_ID)?.inventory[0]?.flags).toBe(NO_FLAGS)
  })

  it('markObjectDirty를 인벤에 넣은 그 문서로 정확히 1회 부르고, 그때 방·인벤은 이미 바뀌어 있다', () => {
    const room = makeRoom({ items: [makeSword()] })
    const { deps, registry, markObjectDirty, markCharacterDirty, newObjectId } = makeDeps({
      character: makeChar(),
      room,
    })
    const seen: { roomLength: number; inventoryIds: string[] }[] = []
    markObjectDirty.mockImplementation(() => {
      seen.push({
        roomLength: room.items.length,
        inventoryIds: (registry.get(ACTOR_ID)?.inventory ?? []).map((o) => o._id),
      })
    })

    run(deps, { type: 'item:get', target: '장검' })

    expect(newObjectId).toHaveBeenCalledTimes(1)
    expect(markObjectDirty).toHaveBeenCalledTimes(1)
    expect(markObjectDirty.mock.calls[0]?.[0]).toBe(registry.get(ACTOR_ID)?.inventory[0])
    expect(seen).toEqual([{ roomLength: 0, inventoryIds: [NEW_OBJECT_ID] }])
    // 캐릭터 문서는 바뀌지 않는다 — 금화 가산 경로가 아니다.
    expect(markCharacterDirty).not.toHaveBeenCalled()
    expect(vi.mocked(pickupMoney)).not.toHaveBeenCalled()
  })

  it('본인 반환은 [item:got, inventory:added, world:room] 순서이고 world:room에 주운 아이템이 없다', () => {
    const coin = makeCoin('i-coin')
    const room = makeRoom({ items: [makeSword(), coin] })
    const { deps, resolveCharacterName } = makeDeps({ character: makeChar(), room })

    const events = run(deps, { type: 'item:get', target: '장검', id: 'g2' })

    expect(events).toEqual([
      { type: 'item:got', itemName: '장검' },
      {
        type: 'inventory:added',
        item: { id: NEW_OBJECT_ID, name: '장검', equipped: false, slot: null },
        index: 0,
      },
      { type: 'world:room', ...projectRoomView(room, resolveCharacterName, ACTOR_VIEW) },
    ])
    const view = events[2]
    expect(view?.type === 'world:room' && view.items.map((i) => i.instanceId)).toEqual(['i-coin'])
    for (const event of events) {
      expect(serverEventSchema.safeParse(event).success).toBe(true)
    }
  })

  it('inventory:added.index는 삽입 뒤 라이브 인벤에서 새 문서의 위치다(중간 삽입)', () => {
    const room = makeRoom({ items: [makeSword()] })
    // NEW_OBJECT_ID보다 작은 id 하나·큰 id 하나 사이로 들어간다.
    const inventory = [
      makeObjectInstance({ _id: '000000000000000000000001' }),
      makeObjectInstance({ _id: 'seed-book' }),
    ]
    const { deps, registry } = makeDeps({ character: makeChar(), inventory, room })

    const events = run(deps, { type: 'item:get', target: '장검' })

    expect(events.map((e) => e.type)).toEqual(['item:got', 'inventory:added', 'world:room'])
    const added = events[1]
    if (added?.type !== 'inventory:added') throw new Error('inventory:added가 아니다')
    expect(added.index).toBe(1)
    expect(registry.get(ACTOR_ID)?.inventory[added.index]?._id).toBe(NEW_OBJECT_ID)
  })

  it('관찰자에게 item:observed → world:room을 본인을 제외해 보낸다', () => {
    const room = makeRoom({ items: [makeSword()] })
    const { deps, sendToRoom } = makeDeps({ character: makeChar(), room })

    run(deps, { type: 'item:get', target: '장검' })

    expect(sendToRoom.mock.calls.map((call) => eventFor(call[1])?.type)).toEqual([
      'item:observed',
      'world:room',
    ])
    expect(sendToRoom.mock.calls[0]?.[1]).toEqual({
      type: 'item:observed',
      actor: { characterId: ACTOR_ID, name: '무한도사' },
      action: 'get',
      itemNames: ['장검'],
      containerName: null,
      amount: null,
      wearflag: null,
    })
    expect(eventFor(sendToRoom.mock.calls[1]?.[1])).toMatchObject({ type: 'world:room', items: [] })
    for (const call of sendToRoom.mock.calls) {
      expect(call[0]).toBe(room)
      expect(call[2]?.has(ACTOR_ID)).toBe(true)
    }
  })
})

describe('createGetHandler — 소유 문서 변환 실패', () => {
  /** 최상위 게이트는 통과하지만 내용물이 저장 스키마 밖(type 15)인 컨테이너. */
  function badChest(): ItemInstance {
    const board = { ...makeItem('i-board', '게시물'), type: 15 }
    return makeSword('i-chest', { name: '상자', type: 5, contains: [board] })
  }

  it('error{internal}을 내고 방·라이브 인벤·마킹·관찰자 전송을 건드리지 않는다', () => {
    const chest = badChest()
    const other = makeCoin('i-coin')
    const room = makeRoom({ items: [chest, other] })
    const inventory = [makeObjectInstance({ _id: 'obj-a' })]
    const { deps, registry, registerSpy, markObjectDirty, markCharacterDirty, sendToRoom, logger } =
      makeDeps({ character: makeChar(), inventory, room })
    registerSpy.mockClear()

    const events = run(deps, { type: 'item:get', target: '상자', id: 'b1' })

    expect(events).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'b1' }),
    ])
    expect(room.items).toHaveLength(2)
    expect(room.items[0]).toBe(chest)
    expect(room.items[1]).toBe(other)
    expect(registerSpy).not.toHaveBeenCalled()
    expect(registry.get(ACTOR_ID)?.inventory).toBe(inventory)
    expect(markObjectDirty).not.toHaveBeenCalled()
    expect(markCharacterDirty).not.toHaveBeenCalled()
    expect(sendToRoom).not.toHaveBeenCalled()
    expect(logger.error).toHaveBeenCalledTimes(1)
  })
})

describe('createGetHandler — 금화 줍기 스탯 파생 실패', () => {
  it('characterStatsEvent가 던지면 예외를 전파하고 방·라이브 레지스트리·마킹·관찰자 전송을 건드리지 않는다', () => {
    vi.mocked(characterStatsEvent).mockImplementationOnce(() => {
      throw new Error('파생 실패')
    })
    const coin = makeCoin('i-coin')
    const room = makeRoom({ items: [coin] })
    const character = makeChar()
    const { deps, registry, registerSpy, markCharacterDirty, sendToRoom } = makeDeps({
      character,
      room,
    })
    registerSpy.mockClear()

    expect(() => run(deps, { type: 'item:get', target: '동전' })).toThrow('파생 실패')

    expect(room.items).toEqual([coin])
    expect(registerSpy).not.toHaveBeenCalled()
    expect(registry.get(ACTOR_ID)?.character).toBe(character)
    expect(markCharacterDirty).not.toHaveBeenCalled()
    expect(sendToRoom).not.toHaveBeenCalled()
  })
})

// ── 거부 경로 ────────────────────────────────────────────────────────────────

type RejectCase = {
  readonly label: string
  readonly character: Character
  readonly room: () => RoomNode
  readonly target: string
  readonly message: string
}

const REJECT_CASES: readonly RejectCase[] = [
  {
    label: 'stone',
    character: makeChar(),
    room: () =>
      makeRoom({
        items: [{ ...makeItem('i-stone', '초인의 돌'), value: 1001, type: 13 }, makeCoin('i-coin')],
      }),
    target: '동전',
    message: '초인의 돌의 힘이 당신이 무언가를 줍는것을 방해합니다.',
  },
  {
    label: 'guarded',
    character: makeChar(),
    room: () =>
      makeRoom({
        items: [makeCoin('i-coin')],
        creatures: [makeCreature('m-1', '문지기', { flags: flagsHex(MGUARD) })],
      }),
    target: '동전',
    message: '문지기이(가) 당신이 어떤것을 줍는 것을 방해합니다.',
  },
  {
    label: 'blind',
    character: makeChar({ statusEffects: { blind: { until: NOW + 10 } } }),
    room: () => makeRoom({ items: [makeCoin('i-coin')] }),
    target: '동전',
    message: '그런 건 보이지 않습니다.',
  },
  {
    label: 'not-found',
    character: makeChar(),
    room: () => makeRoom({ items: [makeCoin('i-coin')] }),
    target: '사과',
    message: '그런건 여기 없어요.',
  },
  {
    label: 'not-takeable',
    character: makeChar(),
    room: () => makeRoom({ items: [makeCoin('i-coin', { flags: flagsHex(ONOTAK) })] }),
    target: '동전',
    message: '주을 수 있는 물건이 아닙니다.',
  },
  {
    label: 'not-yet(type 15)',
    character: makeChar(),
    room: () => makeRoom({ items: [makeSword('i-board', { name: '게시물', type: 15 })] }),
    target: '게시물',
    message: '아직 주울 수 없는 물건입니다.',
  },
  {
    label: 'too-heavy',
    character: makeChar(),
    // 힘 10 캐릭터의 상한(20 + 10*10 = 120)을 넘는다.
    room: () => makeRoom({ items: [makeSword('i-anvil', { name: '모루', weight: 121 })] }),
    target: '모루',
    message: '당신은 더이상 가질 수 없습니다.',
  },
  {
    label: 'not-yet(questnum)',
    character: makeChar(),
    room: () => makeRoom({ items: [makeSword('i-quest', { questnum: 1 })] }),
    target: '장검',
    message: '아직 주울 수 없는 물건입니다.',
  },
  {
    label: 'overflow',
    character: makeChar({ gold: Number.MAX_SAFE_INTEGER - 10 }),
    room: () => makeRoom({ items: [makeCoin('i-coin')] }),
    target: '동전',
    message: '당신은 더이상 가질 수 없습니다.',
  },
]

describe('createGetHandler — 게임 규칙 거부(spec §3.3)', () => {
  it.each(REJECT_CASES)(
    '$label: 상태·마킹·전송 없이 rule_rejected 1개를 correlationId와 함께 낸다',
    ({ character, room: buildRoom, target, message }) => {
      const room = buildRoom()
      const itemsBefore = [...room.items]
      const inventory = [makeObjectInstance({ _id: 'obj-a' })]
      const { deps, registry, markCharacterDirty, markObjectDirty, newObjectId, sendToRoom } =
        makeDeps({ character, inventory, room })

      const events = run(deps, { type: 'item:get', target, id: 'r1' })

      expect(events).toEqual([
        { type: 'error', code: 'rule_rejected', message, correlationId: 'r1' },
      ])
      expect(room.items).toEqual(itemsBefore)
      room.items.forEach((item, i) => expect(item).toBe(itemsBefore[i]))
      expect(registry.get(ACTOR_ID)?.character.gold).toBe(character.gold)
      expect(registry.get(ACTOR_ID)?.inventory).toBe(inventory)
      expect(markCharacterDirty).not.toHaveBeenCalled()
      expect(markObjectDirty).not.toHaveBeenCalled()
      expect(newObjectId).not.toHaveBeenCalled()
      expect(sendToRoom).not.toHaveBeenCalled()
    },
  )

  it('overflow는 pickupMoney를 호출하기 전에 거부한다(D12·D14)', () => {
    const room = makeRoom({ items: [makeCoin('i-coin')] })
    const { deps } = makeDeps({ character: makeChar({ gold: Number.MAX_SAFE_INTEGER - 10 }), room })

    const events = run(deps, { type: 'item:get', target: '동전' })

    expect(events[0]).toMatchObject({ type: 'error', code: 'rule_rejected' })
    expect(vi.mocked(pickupMoney)).not.toHaveBeenCalled()
  })
})

describe('createGetHandler — 조립 오류(internal)', () => {
  it('라이브 미등록 actor는 error{internal}', () => {
    const room = makeRoom({ items: [makeCoin('i-coin')] })
    const { deps, sendToRoom } = makeDeps({ room })

    const events = run(deps, { type: 'item:get', target: '동전', id: 'x1' })

    expect(events).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'x1' }),
    ])
    expect(room.items).toHaveLength(1)
    expect(sendToRoom).not.toHaveBeenCalled()
  })

  it('방 미해석은 error{internal}', () => {
    const { deps, markCharacterDirty } = makeDeps({ character: makeChar() })

    const events = run(deps, { type: 'item:get', target: '동전', id: 'x2' })

    expect(events).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'x2' }),
    ])
    expect(markCharacterDirty).not.toHaveBeenCalled()
  })
})

// ── instanceId 지목 ──────────────────────────────────────────────────────────

describe('createGetHandler — instanceId 지목', () => {
  it('id로 지목한 금화를 주우면 그 참조만 방에서 빠지고 item:gotGold를 낸다', () => {
    const first = makeCoin('i-coin-1')
    const second = makeCoin('i-coin-2', { value: 50 })
    const room = makeRoom({ items: [first, second] })
    const { deps, registry } = makeDeps({ character: makeChar(), room })

    const events = run(deps, { type: 'item:get', instanceId: 'i-coin-2', id: 'g1' })

    expect(events[0]).toEqual({ type: 'item:gotGold', name: '37냥', amount: 50, gold: 150 })
    expect(events[1]).toMatchObject({ type: 'character:stats', gold: 150 })
    expect(events[2]?.type).toBe('world:room')
    expect(room.items).toEqual([first])
    expect(room.items[0]).toBe(first)
    expect(registry.get(ACTOR_ID)?.character.gold).toBe(150)
  })

  it('미해석 id는 상태·전송 없이 rule_rejected(not-found 문구)로 거부한다', () => {
    const coin = makeCoin('i-coin')
    const room = makeRoom({ items: [coin] })
    const { deps, markCharacterDirty, sendToRoom } = makeDeps({ character: makeChar(), room })

    const events = run(deps, { type: 'item:get', instanceId: 'i-gone', id: 'g2' })

    expect(events).toEqual([
      { type: 'error', code: 'rule_rejected', message: '그런건 여기 없어요.', correlationId: 'g2' },
    ])
    expect(room.items).toEqual([coin])
    expect(markCharacterDirty).not.toHaveBeenCalled()
    expect(sendToRoom).not.toHaveBeenCalled()
  })

  it('경비 몬스터가 있으면 미해석 id도 guarded 문구로 거부한다(경비가 대상 해석보다 먼저)', () => {
    const room = makeRoom({
      items: [makeCoin('i-coin')],
      creatures: [makeCreature('c-guard', '문지기', { flags: flagsHex(MGUARD) })],
    })
    const { deps } = makeDeps({ character: makeChar(), room })

    const events = run(deps, { type: 'item:get', instanceId: 'i-gone', id: 'g3' })

    expect(events).toEqual([
      {
        type: 'error',
        code: 'rule_rejected',
        message: '문지기이(가) 당신이 어떤것을 줍는 것을 방해합니다.',
        correlationId: 'g3',
      },
    ])
  })

  // 스키마 refine이 막아 라이브 도달 불가인 방어선 — 핸들러를 직접 불러 확인한다.
  it.each([
    ['둘 다 없음', { type: 'item:get', id: 'b1' }],
    ['둘 다 있음', { type: 'item:get', target: '동전', instanceId: 'i-coin', id: 'b1' }],
  ] as const)('지목 필드가 %s면 상태 변경 없이 bad_payload', (_label, command) => {
    const coin = makeCoin('i-coin')
    const room = makeRoom({ items: [coin] })
    const { deps, markCharacterDirty, sendToRoom } = makeDeps({ character: makeChar(), room })

    const events = run(deps, command)

    expect(events).toEqual([
      { type: 'error', code: 'bad_payload', message: BAD_PAYLOAD_MESSAGE, correlationId: 'b1' },
    ])
    expect(room.items).toEqual([coin])
    expect(markCharacterDirty).not.toHaveBeenCalled()
    expect(sendToRoom).not.toHaveBeenCalled()
  })
})

// ── 은신 해제(#247) ──────────────────────────────────────────────────────────

/**
 * 줍기 은신 해제 지점(스펙 §3.3) — 오라클 get()은 인자 검사(command2.c:705) 뒤 `F_CLR(PHIDDN)`(712)을 하고
 * 그다음 판정을 한다. 즉 지목이 있으면 판정 거부여도 풀리고, 지목이 없으면 풀리지 않는다.
 */
describe('createGetHandler — 은신 해제', () => {
  const HIDDEN = { hidden: { until: NOW + 100 } } as const

  it('숨은 줍는 사람은 판정 거부(not-found)여도 은신이 풀린다', () => {
    const room = makeRoom({ items: [makeCoin('i-coin')] })
    const { deps, registry, releaseStealth, broadcastVisibility } = makeDeps({
      character: makeChar(HIDDEN),
      room,
    })

    const events = run(deps, { type: 'item:get', target: '사과', id: 'h1' })

    expect(events[0]).toMatchObject({ type: 'error', code: 'rule_rejected' })
    expect(releaseStealth).toHaveBeenCalledTimes(1)
    expect(releaseStealth).toHaveBeenCalledWith(ACTOR_ID)
    expect(registry.get(ACTOR_ID)?.character.hidden).toBeNull()
    expect(broadcastVisibility).toHaveBeenCalledWith(room, { characterId: ACTOR_ID }, 'revealed')
  })

  it('지목 필드가 없으면(bad_payload) 은신을 풀지 않는다', () => {
    const room = makeRoom({ items: [makeCoin('i-coin')] })
    const { deps, registry, releaseStealth } = makeDeps({ character: makeChar(HIDDEN), room })

    const events = run(deps, { type: 'item:get', id: 'h2' })

    expect(events[0]).toMatchObject({ type: 'error', code: 'bad_payload' })
    expect(releaseStealth).not.toHaveBeenCalled()
    expect(registry.get(ACTOR_ID)?.character.hidden).toEqual({ until: NOW + 100 })
  })

  it('금화 줍기 성공 후 라이브 문서의 hidden이 null로 남는다(옛 엔트리로 되쓰지 않음)', () => {
    const room = makeRoom({ items: [makeCoin('i-coin')] })
    const { deps, registry, markCharacterDirty } = makeDeps({ character: makeChar(HIDDEN), room })

    run(deps, { type: 'item:get', target: '동전' })

    const after = registry.get(ACTOR_ID)?.character
    expect(after?.gold).toBe(137)
    expect(after?.hidden).toBeNull()
    // 해제 1회 + 금화 가산 1회 — 마지막 마킹 문서도 해제된 상태다.
    expect(markCharacterDirty).toHaveBeenCalledTimes(2)
    expect(markCharacterDirty).toHaveBeenLastCalledWith(
      ACTOR_ID,
      expect.objectContaining({ hidden: null, gold: 137 }),
    )
  })

  it('일반 아이템 줍기 성공 후 라이브 문서의 hidden이 null로 남는다(옛 엔트리로 되쓰지 않음)', () => {
    const room = makeRoom({ items: [makeSword()] })
    const { deps, registry } = makeDeps({ character: makeChar(HIDDEN), room })

    run(deps, { type: 'item:get', target: '장검' })

    const after = registry.get(ACTOR_ID)
    expect(after?.inventory.map((o) => o._id)).toEqual([NEW_OBJECT_ID])
    expect(after?.character.hidden).toBeNull()
  })

  it('방 미해석(internal)이면 은신을 풀지 않는다', () => {
    const { deps, registry, releaseStealth } = makeDeps({ character: makeChar(HIDDEN) })

    const events = run(deps, { type: 'item:get', target: '장검', id: 'h3' })

    expect(events[0]).toMatchObject({ type: 'error', code: 'internal' })
    expect(releaseStealth).not.toHaveBeenCalled()
    expect(registry.get(ACTOR_ID)?.character.hidden).toEqual({ until: NOW + 100 })
  })

  it('라이브 미등록(internal)이면 해제 헬퍼를 부르지 않는다', () => {
    const { deps, releaseStealth } = makeDeps({ room: makeRoom({ items: [makeSword()] }) })

    const events = run(deps, { type: 'item:get', target: '장검', id: 'h4' })

    expect(events[0]).toMatchObject({ type: 'error', code: 'internal' })
    expect(releaseStealth).not.toHaveBeenCalled()
  })

  it('해제 헬퍼가 undefined를 돌려주면 조회한 엔트리로 폴백해 줍기를 마친다', () => {
    const room = makeRoom({ items: [makeSword()] })
    const { deps, registry } = makeDeps({ character: makeChar(), room })

    const events = run(
      { ...deps, releaseStealth: () => undefined },
      {
        type: 'item:get',
        target: '장검',
      },
    )

    expect(events.map((e) => e.type)).toEqual(['item:got', 'inventory:added', 'world:room'])
    expect(registry.get(ACTOR_ID)?.inventory.map((o) => o._id)).toEqual([NEW_OBJECT_ID])
  })

  it('숨지 않은 줍는 사람은 해제 헬퍼를 부르되 추가 마킹이 없다', () => {
    const room = makeRoom({ items: [makeSword()] })
    const { deps, releaseStealth, markCharacterDirty, broadcastVisibility } = makeDeps({
      character: makeChar(),
      room,
    })

    run(deps, { type: 'item:get', target: '장검' })

    expect(releaseStealth).toHaveBeenCalledTimes(1)
    expect(markCharacterDirty).not.toHaveBeenCalled()
    expect(broadcastVisibility).not.toHaveBeenCalled()
  })
})

// ── 라우팅 ───────────────────────────────────────────────────────────────────

describe('item:get 라우팅', () => {
  const testChannelPort: ChannelPort = { deliver: () => {} }
  const testPermission: PermissionPort = { check: () => true }

  it('빈 target은 bad_payload로 거부되고 핸들러가 호출되지 않는다', () => {
    const { deps, getSpy } = makeDeps({ character: makeChar(), room: makeRoom() })
    const registry = createCommandRegistry(testChannelPort, { get: deps })

    const result = dispatch(
      registry,
      { type: 'item:get', target: '', id: 'c1' },
      actor,
      testPermission,
    )

    expect(result.outcome).toBe('rejected')
    expect(result.events[0]).toMatchObject({
      type: 'error',
      code: 'bad_payload',
      correlationId: 'c1',
    })
    expect(getSpy).not.toHaveBeenCalled()
  })

  it('get deps를 주면 item:get이 핸들러로 디스패치된다', () => {
    const room = makeRoom({ items: [makeCoin('i-coin')] })
    const { deps } = makeDeps({ character: makeChar(), room })
    const registry = createCommandRegistry(testChannelPort, { get: deps })

    const result = dispatch(registry, { type: 'item:get', target: '동전' }, actor, testPermission)

    expect(result.outcome).toBe('handled')
    expect(result.events.map((e) => e.type)).toEqual([
      'item:gotGold',
      'character:stats',
      'world:room',
    ])
  })

  it('get deps 없이 만든 레지스트리에서는 item:get이 unknown_type', () => {
    const registry = createCommandRegistry(testChannelPort)

    const result = dispatch(registry, { type: 'item:get', target: '동전' }, actor, testPermission)

    expect(result.outcome).toBe('rejected')
    expect(result.events[0]).toMatchObject({ type: 'error', code: 'unknown_type' })
  })
})
