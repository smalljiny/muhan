import { describe, it, expect } from 'vitest'
import {
  serverEventSchema,
  type ClientCommand,
  type ItemInstance,
  type ObjectInstance,
  type ServerEvent,
} from 'shared'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { toOwnedObject } from '../../items/toOwnedObject.js'
import { MONEY } from '../../items/taxonomy.js'
import { MGUARD, OSCENE, PDINVI, PINVIS } from '../../world/hexFlags.js'
import { flagsHex, makeCreature, makeItem, NO_FLAGS } from '../../world/roomFixtures.testutil.js'
import { normalizeHandlerEvents } from '../router.js'
import { toInventoryItemView } from '../inventoryView.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { createGetHandler } from './get.js'
import { roomViewFor } from './itemObservers.js'
import {
  ACTOR,
  ACTOR_ID,
  NOW,
  OBSERVER_ID,
  SEER_ID,
  receivedBy,
  setupItemHandler,
  type ItemHandlerSetupOptions,
} from './itemHandler.testutil.js'

/**
 * `item:get{all:true, target?}` — `모두` 줍기 핸들러 경로(오라클 `get_all_rom`, command2.c:909-1030, 스펙 §3.2·§3.3).
 * 판정 규칙 자체(제외 조건·누적 판정)는 `items/all.test.ts`가 고정하고, 여기서는 상태 변경·이벤트 순서·마킹·통지를 본다.
 */

/** 오라클 원문(command2.c:1003·1015). */
const EMPTY_MESSAGE = '여기에는 아무것도 없습니다.'
const HEAVY_MESSAGE = '가지고 있는것이 너무 무거워 더이상 가질 수가 없습니다.'

/** 픽스처 `newObjectId` 순서값. */
const ID1 = '650000000000000000000001'
const ID2 = '650000000000000000000002'
/** 이름(`횃불`)이 새 문서들(`장검`·`방패`)보다 뒤인 기존 소지품 — 새 문서가 그 앞에 드는 그 시점 index를 본다. */
const EXISTING = makeObjectInstance({ _id: '650000000000000000000000', name: '횃불' })

const ALL: ClientCommand = { type: 'item:get', all: true, id: 'c1' }

function sword(): ItemInstance {
  return makeItem('i-sword', '장검', NO_FLAGS, [], { type: 1, weight: 10, keys: ['검'] })
}
function shield(): ItemInstance {
  return makeItem('i-shield', '방패', NO_FLAGS, [], { type: 5, weight: 8 })
}
function coin(value = 37): ItemInstance {
  return makeItem('i-coin', `${value}냥`, NO_FLAGS, [], { type: MONEY, value })
}
function rock(): ItemInstance {
  return makeItem('i-rock', '바위', NO_FLAGS, [], { type: 1, weight: 1_000_000 })
}

function ownedDoc(item: ItemInstance, id: string): ObjectInstance {
  const result = toOwnedObject(item, ACTOR_ID, id)
  if (!result.ok) throw new Error('픽스처 변환 실패')
  return result.doc
}

function run(
  items: ItemInstance[],
  command: ClientCommand = ALL,
  options: ItemHandlerSetupOptions = {},
) {
  const h = setupItemHandler({ inventory: [EXISTING], ...options })
  h.room.items.push(...items)
  const events = normalizeHandlerEvents(createGetHandler(h.deps)(command, ACTOR))
  return { ...h, events }
}

function rejection(message: string): ServerEvent {
  return { type: 'error', code: 'rule_rejected', message, correlationId: 'c1' }
}

describe('handleGetAll — 성공', () => {
  it('본인에게 item:gotAll → inventory:added×N → character:stats → world:room을 돌려준다', () => {
    const [first, second] = [sword(), shield()]
    const h = run([first, coin(), second])

    expect(h.events).toEqual([
      { type: 'item:gotAll', items: ['장검', '37냥', '방패'], gold: 137 },
      { type: 'inventory:added', item: toInventoryItemView(ownedDoc(first, ID1)), index: 0 },
      { type: 'inventory:added', item: toInventoryItemView(ownedDoc(second, ID2)), index: 0 },
      characterStatsEvent(h.registry.get(ACTOR_ID)!.character, NOW),
      roomViewFor(h.deps, h.room, ACTOR_ID),
    ])
    expect(h.registry.get(ACTOR_ID)?.character.gold).toBe(137)
  })

  it('보내는 이벤트가 모두 와이어 스키마를 통과한다', () => {
    const { events } = run([sword(), coin(), rock()])

    for (const event of events) expect(serverEventSchema.safeParse(event).success).toBe(true)
  })

  it('금화가 없으면 gold null이고 character:stats·markCharacterDirty가 없다', () => {
    const h = run([sword()])

    expect(h.events.map((event) => event.type)).toEqual([
      'item:gotAll',
      'inventory:added',
      'world:room',
    ])
    expect(h.events[0]).toEqual({ type: 'item:gotAll', items: ['장검'], gold: null })
    expect(h.marks).toEqual([['objectDirty', ID1]])
  })

  it('금화만이면 inventory:added 없이 item:gotAll → character:stats → world:room이다', () => {
    const h = run([coin(30)])

    expect(h.events.map((event) => event.type)).toEqual([
      'item:gotAll',
      'character:stats',
      'world:room',
    ])
    expect(h.events[0]).toEqual({ type: 'item:gotAll', items: ['30냥'], gold: 130 })
    expect(h.marks).toEqual([['character', ACTOR_ID]])
  })

  it('room.items에서 성공분만 빼고 남은 원소는 같은 참조로 둔다', () => {
    const scenery = makeItem('i-scene', '분수', flagsHex(OSCENE))
    const heavy = rock()
    const h = run([sword(), scenery, coin(), heavy])

    expect(h.room.items).toHaveLength(2)
    expect(h.room.items[0]).toBe(scenery)
    expect(h.room.items[1]).toBe(heavy)
  })

  it('소지품은 새 배열로 인벤 순서 삽입하고 이전 배열은 바꾸지 않는다', () => {
    const [first, second] = [sword(), shield()]
    const h = setupItemHandler({ inventory: [EXISTING] })
    h.room.items.push(first, second)
    const before = h.registry.get(ACTOR_ID)!.inventory

    createGetHandler(h.deps)(ALL, ACTOR)

    expect(h.registry.get(ACTOR_ID)?.inventory).toEqual([
      ownedDoc(second, ID2),
      ownedDoc(first, ID1),
      EXISTING,
    ])
    expect(before).toEqual([EXISTING])
  })

  it('마킹은 새 문서마다 markObjectDirty 1회(삽입 순서) 뒤 금화면 markCharacterDirty 1회다', () => {
    const h = run([sword(), coin(), shield()])

    expect(h.marks).toEqual([
      ['objectDirty', ID1],
      ['objectDirty', ID2],
      ['character', ACTOR_ID],
    ])
    expect(h.deps.markObjectDeleted).not.toHaveBeenCalled()
  })

  it('이름 필터 {all, target}는 맞는 것만 줍는다', () => {
    const h = run([shield(), sword()], { type: 'item:get', all: true, target: '검', id: 'c1' })

    expect(h.events[0]).toEqual({ type: 'item:gotAll', items: ['장검'], gold: null })
    expect(h.room.items.map((item) => item.instanceId)).toEqual(['i-shield'])
  })

  it('은신을 풀고 해제된 엔트리를 등록 기반으로 쓴다', () => {
    const h = run([coin()], ALL, { character: { hidden: { until: NOW + 10 } } })

    expect(h.deps.releaseStealth).toHaveBeenCalledWith(ACTOR_ID)
    expect(h.registry.get(ACTOR_ID)?.character.hidden).toBeNull()
  })
})

describe('handleGetAll — 일부 실패 안내', () => {
  it('무게 실패가 있으면 결과 이벤트들 끝에 너무 무거워 안내를 붙인다', () => {
    const h = run([sword(), rock(), coin()])

    expect(h.events.map((event) => event.type)).toEqual([
      'item:gotAll',
      'inventory:added',
      'character:stats',
      'world:room',
      'error',
    ])
    expect(h.events[0]).toEqual({ type: 'item:gotAll', items: ['장검', '37냥'], gold: 137 })
    expect(h.events.at(-1)).toEqual(rejection(HEAVY_MESSAGE))
  })

  it('이미 완료한 임무 물건은 바닥에 두고 너무 무거워 안내를 붙인다', () => {
    const quest = makeItem('i-q', '편지', NO_FLAGS, [], { type: 1, questnum: 2 })
    const h = run([quest, sword()], ALL, { character: { completedQuests: [2] } })

    expect(h.events.map((event) => event.type)).toEqual([
      'item:gotAll',
      'inventory:added',
      'world:room',
      'error',
    ])
    expect(h.events.at(-1)).toEqual(rejection(HEAVY_MESSAGE))
    expect(h.room.items).toEqual([quest])
  })
})

describe('handleGetAll — 전체 거부(상태 불변)', () => {
  function expectUnchanged(h: ReturnType<typeof run>, floor: readonly ItemInstance[]) {
    expect(h.room.items).toEqual(floor)
    expect(h.registry.get(ACTOR_ID)?.inventory).toEqual([EXISTING])
    expect(h.registry.get(ACTOR_ID)?.character.gold).toBe(100)
    expect(h.marks).toEqual([])
    expect(h.sendToRoom).not.toHaveBeenCalled()
  }

  it.each<[string, () => ItemInstance[], string]>([
    ['바닥이 비어 있음', () => [], EMPTY_MESSAGE],
    ['제외 대상뿐', () => [makeItem('i-scene', '분수', flagsHex(OSCENE))], EMPTY_MESSAGE],
    ['not-yet뿐', () => [makeItem('i-b', '게시물', NO_FLAGS, [], { type: 15 })], EMPTY_MESSAGE],
    ['무게 실패뿐', () => [rock()], HEAVY_MESSAGE],
  ])('%s → error 하나', (_label, makeFloor, message) => {
    const floor = makeFloor()
    const h = run(floor)

    expect(h.events).toEqual([rejection(message)])
    expectUnchanged(h, floor)
  })

  it('필터와 맞는 것이 없으면 아무것도 없다고 거부한다', () => {
    const floor = [sword()]
    const h = run(floor, { type: 'item:get', all: true, target: '방패', id: 'c1' })

    expect(h.events).toEqual([rejection(EMPTY_MESSAGE)])
    expectUnchanged(h, floor)
  })

  it('사전 게이트(경비)에 걸리면 거부하고 상태는 그대로지만 은신은 풀린다(command2.c:712)', () => {
    const floor = [sword()]
    const h = setupItemHandler({
      inventory: [EXISTING],
      character: { hidden: { until: NOW + 10 } },
      room: { creatures: [makeCreature('m-1', '문지기', { flags: flagsHex(MGUARD) })] },
    })
    h.room.items.push(...floor)

    const events = normalizeHandlerEvents(createGetHandler(h.deps)(ALL, ACTOR))

    expect(events).toEqual([rejection('문지기이(가) 당신이 어떤것을 줍는 것을 방해합니다.')])
    expectUnchanged({ ...h, events }, floor)
    expect(h.registry.get(ACTOR_ID)?.character.hidden).toBeNull()
  })

  it('필터 없는 {all:true}도 bad_payload가 아니다', () => {
    const { events } = run([])

    expect(events[0]).toMatchObject({ type: 'error', code: 'rule_rejected' })
  })
})

describe('handleGetAll — 소유 문서 변환 실패', () => {
  /** 저장 스키마 밖(type 15) 내용물을 담은 바닥 컨테이너 — 최상위 판정은 통과하지만 변환이 실패한다. */
  function brokenBag(): ItemInstance {
    const board = makeItem('i-board', '게시물', NO_FLAGS, [], { type: 15 })
    return makeItem('i-bag', '자루', NO_FLAGS, [board], { type: 8 })
  }

  it('실패 항목만 로그 후 건너뛰고 나머지는 줍는다', () => {
    const bag = brokenBag()
    const h = run([bag, sword()])

    expect(h.events[0]).toEqual({ type: 'item:gotAll', items: ['장검'], gold: null })
    expect(h.room.items).toEqual([bag])
    expect(h.deps.logger.error).toHaveBeenCalledTimes(1)
    expect(h.marks).toEqual([['objectDirty', ID2]])
  })

  it('남는 성공이 없으면 error{internal} 하나이고 상태는 그대로다', () => {
    const bag = brokenBag()
    const h = run([bag])

    expect(h.events).toHaveLength(1)
    expect(h.events[0]).toMatchObject({ type: 'error', code: 'internal', correlationId: 'c1' })
    expect(h.room.items).toEqual([bag])
    expect(h.marks).toEqual([])
    expect(h.sendToRoom).not.toHaveBeenCalled()
  })
})

describe('handleGetAll — 관찰자 통지', () => {
  function observed(itemNames: string[]) {
    return {
      type: 'item:observed',
      actor: { characterId: ACTOR_ID, name: '무한도사' },
      action: 'get',
      itemNames,
      containerName: null,
      amount: null,
      wearflag: null,
    }
  }

  it('관찰자는 item:observed{action:get, itemNames} → world:room을 받는다(통지 1회)', () => {
    const h = run([sword(), coin()])

    const received = receivedBy(h.sendToRoom, OBSERVER_ID)
    expect(received.map((event) => event.type)).toEqual(['item:observed', 'world:room'])
    expect(received[0]).toEqual(observed(['장검', '37냥']))
    expect(receivedBy(h.sendToRoom, ACTOR_ID)).toEqual([])
  })

  it('투명 행위자는 감지 못하는 관찰자에게 item:observed를 생략하고 world:room만 보낸다', () => {
    const h = run([sword()], ALL, {
      actorFlags: { [ACTOR_ID]: flagsHex(PINVIS), [SEER_ID]: flagsHex(PDINVI) },
    })

    expect(receivedBy(h.sendToRoom, OBSERVER_ID).map((event) => event.type)).toEqual(['world:room'])
    expect(receivedBy(h.sendToRoom, SEER_ID)[0]).toEqual(observed(['장검']))
  })
})
