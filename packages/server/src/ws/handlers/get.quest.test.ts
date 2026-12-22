import { describe, it, expect } from 'vitest'
import {
  serverEventSchema,
  type ClientCommand,
  type ItemInstance,
  type ObjectInstance,
  type ServerEvent,
} from 'shared'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { MONEY } from '../../items/taxonomy.js'
import { toOwnedObject } from '../../items/toOwnedObject.js'
import { makeItem, NO_FLAGS } from '../../world/roomFixtures.testutil.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { toInventoryItemView } from '../inventoryView.js'
import { normalizeHandlerEvents } from '../router.js'
import { createGetHandler, type GetHandlerDeps } from './get.js'
import { roomViewFor } from './itemObservers.js'
import {
  ACTOR,
  ACTOR_ID,
  NOW,
  OBSERVER_ID,
  receivedBy,
  setupItemHandler,
  type ItemHandlerSetupOptions,
} from './itemHandler.testutil.js'

/**
 * 임무 물건 단일 줍기(quest-completion-rewards 스펙 §3.3·§3.4) — 오라클 `command2.c:778-804`. 처음 주우면 기록과
 * 보상을 함께 확정하고, 이미 완료했으면 아무것도 바꾸지 않고 원문으로 거부한다.
 */

const DONE_MESSAGE = '당신은 그것을 주울수 없습니다. 이미 당신은 임무를 완수하였습니다..'
const NEW_ID = '650000000000000000000001'
/** 원본 `quest_exp`의 5번 값과 영역 몫. 픽스처 시작 경험치는 50이다. */
const QUEST_NO = 5
const QUEST_EXP = 5000
const QUEST_SHARE = 555
const START_EXP = 50
const EXISTING = makeObjectInstance({ _id: '650000000000000000000000', name: '횃불' })

function letter(overrides: Partial<ItemInstance> = {}): ItemInstance {
  return makeItem('i-letter', '편지', NO_FLAGS, [], {
    type: 5,
    weight: 1,
    questnum: QUEST_NO,
    ...overrides,
  })
}

function questCoin(): ItemInstance {
  return letter({ name: '37냥', keys: ['동전'], type: MONEY, value: 37 })
}

/** 저장 스키마 밖(type 15) 내용물이 들어 변환에 실패하는 임무 물건. */
function brokenLetter(): ItemInstance {
  return letter({ contains: [makeItem('i-board', '게시물', NO_FLAGS, [], { type: 15 })] })
}

function ownedDoc(item: ItemInstance): ObjectInstance {
  const result = toOwnedObject(item, ACTOR_ID, NEW_ID)
  if (!result.ok) throw new Error('픽스처 변환 실패')
  return result.doc
}

/** 완료 준비가 전투상태를 읽다가 실패하는 레지스트리. */
function failingCombatRegistry(
  registry: GetHandlerDeps['combatRegistry'],
): GetHandlerDeps['combatRegistry'] {
  return {
    ...registry,
    get: () => {
      throw new Error('준비 실패')
    },
  }
}

function setup(items: ItemInstance[], options: ItemHandlerSetupOptions = {}) {
  const h = setupItemHandler({ inventory: [EXISTING], ...options })
  h.room.items.push(...items)
  const get = (target: string): readonly ServerEvent[] => {
    const command: ClientCommand = { type: 'item:get', target, id: 'c1' }
    return normalizeHandlerEvents(createGetHandler(h.deps)(command, ACTOR))
  }
  return { ...h, get }
}

function rejection(message: string): ServerEvent {
  return { type: 'error', code: 'rule_rejected', message, correlationId: 'c1' }
}

describe('임무 물건 단일 줍기 — 처음 얻음', () => {
  it('item:got → inventory:added → quest:completed → character:stats → world:room 순서다', () => {
    const item = letter()
    const h = setup([item])

    const events = h.get('편지')

    const live = h.registry.get(ACTOR_ID)!
    expect(events).toEqual([
      { type: 'item:got', itemName: '편지' },
      { type: 'inventory:added', item: toInventoryItemView(ownedDoc(item)), index: 0 },
      { type: 'quest:completed', source: 'get', experience: QUEST_EXP },
      characterStatsEvent(live.character, NOW),
      roomViewFor(h.deps, h.room, ACTOR_ID),
    ])
    for (const event of events) expect(serverEventSchema.safeParse(event).success).toBe(true)
    expect(live.character).toMatchObject({
      experience: START_EXP + QUEST_EXP,
      realm: [QUEST_SHARE, QUEST_SHARE, QUEST_SHARE, QUEST_SHARE],
      completedQuests: [QUEST_NO],
    })
    expect(live.inventory).toEqual([ownedDoc(item), EXISTING])
    expect(h.room.items).toEqual([])
  })

  it('저장 표시는 새 물건 → 캐릭터 꼬리 이동이고 일반 캐릭터 표시는 쓰지 않는다', () => {
    const h = setup([letter()])

    h.get('편지')

    expect(h.marks).toEqual([
      ['objectDirty', NEW_ID],
      ['characterRelocating', ACTOR_ID],
    ])
    expect(h.deps.markCharacterDirtyRelocating).toHaveBeenCalledWith(
      ACTOR_ID,
      h.registry.get(ACTOR_ID)!.character,
    )
  })

  it('전투 중이면 전투상태의 체력을 문서에 싣고 오른 영역으로 재조립한다', () => {
    const h = setup([letter()])
    const registerCombat = h.seedCombatState()
    h.deps.combatRegistry.get(ACTOR_ID)!.hpCurrent = 3

    h.get('편지')

    expect(h.registry.get(ACTOR_ID)?.character.hpCurrent).toBe(3)
    expect(registerCombat).toHaveBeenCalledTimes(1)
    expect(h.deps.combatRegistry.get(ACTOR_ID)).toMatchObject({
      hpCurrent: 3,
      realm: [QUEST_SHARE, QUEST_SHARE, QUEST_SHARE, QUEST_SHARE],
    })
  })

  it('은신을 푼 엔트리에 완료를 기록한다', () => {
    const h = setup([letter()], { character: { hidden: { until: NOW + 10 } } })

    h.get('편지')

    expect(h.registry.get(ACTOR_ID)?.character).toMatchObject({
      hidden: null,
      completedQuests: [QUEST_NO],
    })
  })

  it('관찰자는 일반 물건과 같은 통지를 받고 완료는 듣지 않는다', () => {
    const quest = setup([letter()])
    const plain = setup([letter({ questnum: 0 })])

    quest.get('편지')
    plain.get('편지')

    const received = receivedBy(quest.sendToRoom, OBSERVER_ID)
    expect(received.map((event) => event.type)).toEqual(['item:observed', 'world:room'])
    expect(received).toEqual(receivedBy(plain.sendToRoom, OBSERVER_ID))
  })
})

describe('임무 금화 단일 줍기(D7)', () => {
  it('금화와 완료를 한 문서에 싣고 item:gotGold → quest:completed → character:stats → world:room이다', () => {
    const h = setup([questCoin()])

    const events = h.get('동전')

    const { character, inventory } = h.registry.get(ACTOR_ID)!
    expect(events).toEqual([
      { type: 'item:gotGold', name: '37냥', amount: 37, gold: 137 },
      { type: 'quest:completed', source: 'get', experience: QUEST_EXP },
      characterStatsEvent(character, NOW),
      roomViewFor(h.deps, h.room, ACTOR_ID),
    ])
    expect(character).toMatchObject({
      gold: 137,
      experience: START_EXP + QUEST_EXP,
      completedQuests: [QUEST_NO],
    })
    expect(inventory).toEqual([EXISTING])
    expect(h.marks).toEqual([['characterRelocating', ACTOR_ID]])
    expect(h.room.items).toEqual([])
  })
})

describe('임무 물건 단일 줍기 — 거부와 실패(상태 불변)', () => {
  function expectUnchanged(h: ReturnType<typeof setup>, before: unknown, floor: ItemInstance[]) {
    expect(h.registry.get(ACTOR_ID)).toBe(before)
    expect(h.room.items).toEqual(floor)
    expect(h.marks).toEqual([])
    expect(h.sendToRoom).not.toHaveBeenCalled()
  }

  it.each([
    { label: '일반 물건', make: () => letter(), target: '편지' },
    { label: '금화', make: questCoin, target: '동전' },
  ])('이미 완료했으면 $label을 원문으로 거부한다', ({ make, target }) => {
    const item = make()
    const h = setup([item], { character: { completedQuests: [QUEST_NO] } })
    const before = h.registry.get(ACTOR_ID)

    expect(h.get(target)).toEqual([rejection(DONE_MESSAGE)])
    expectUnchanged(h, before, [item])
  })

  it('주운 뒤 같은 번호를 다시 주우면 거부하고 경험치를 더 주지 않는다', () => {
    const second = letter({ instanceId: 'i-second' })
    const h = setup([letter(), second])
    h.get('편지')
    const before = h.registry.get(ACTOR_ID)
    h.marks.length = 0
    h.sendToRoom.mockClear()

    expect(h.get('편지')).toEqual([rejection(DONE_MESSAGE)])
    expectUnchanged(h, before, [second])
  })

  it('소유 문서 변환에 실패하면 error{internal}이고 완료를 기록하지 않는다', () => {
    const item = brokenLetter()
    const h = setup([item])
    const before = h.registry.get(ACTOR_ID)

    expect(h.get('편지')).toEqual([expect.objectContaining({ type: 'error', code: 'internal' })])
    expectUnchanged(h, before, [item])
  })

  it.each([
    ['일반 물건', letter()],
    ['금화', questCoin()],
  ])('완료 준비가 던지면 바닥·라이브·저장 표시를 건드리지 않는다 — %s', (_label, item) => {
    const h = setupItemHandler({ inventory: [EXISTING] })
    h.room.items.push(item)
    const before = h.registry.get(ACTOR_ID)
    const deps = { ...h.deps, combatRegistry: failingCombatRegistry(h.deps.combatRegistry) }
    const command: ClientCommand = { type: 'item:get', target: item.keys[0] ?? item.name }

    expect(() => createGetHandler(deps)(command, ACTOR)).toThrow('준비 실패')

    expect(h.room.items).toEqual([item])
    expect(h.registry.get(ACTOR_ID)).toBe(before)
    expect(h.marks).toEqual([])
    expect(h.sendToRoom).not.toHaveBeenCalled()
  })
})
