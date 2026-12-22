import { describe, it, expect } from 'vitest'
import {
  serverEventSchema,
  type ClientCommand,
  type ItemInstance,
  type ObjectInstance,
  type ServerEvent,
} from 'shared'
import { MONEY } from '../../items/taxonomy.js'
import { toOwnedObject } from '../../items/toOwnedObject.js'
import { makeItem, NO_FLAGS } from '../../world/roomFixtures.testutil.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { toInventoryItemView } from '../inventoryView.js'
import { normalizeHandlerEvents } from '../router.js'
import { createGetHandler } from './get.js'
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
 * 임무 물건이 섞인 `모두` 줍기(quest-completion-rewards 스펙 §3.3·§3.4) — 오라클 `command2.c:958-980`. 실제로 줍는
 * 항목의 번호만 기록하고, 금화 가산과 임무 보상을 한 문서에 싣는다.
 */

const HEAVY_MESSAGE = '가지고 있는것이 너무 무거워 더이상 가질 수가 없습니다.'
const ID1 = '650000000000000000000001'
const ID2 = '650000000000000000000002'
/** 원본 `quest_exp`의 2·3번 값과 영역 몫. 픽스처 시작 경험치는 50, 금화는 100이다. */
const EXP_2 = 500
const EXP_3 = 1000
const SHARE_BOTH = 55 + 111
const START_EXP = 50

const ALL: ClientCommand = { type: 'item:get', all: true, id: 'c1' }

function questItem(
  id: string,
  name: string,
  questnum: number,
  overrides: Partial<ItemInstance> = {},
): ItemInstance {
  return makeItem(id, name, NO_FLAGS, [], { type: 5, weight: 1, questnum, ...overrides })
}
function coin(questnum = 0): ItemInstance {
  return questItem('i-coin', '37냥', questnum, { type: MONEY, value: 37 })
}
/** 저장 스키마 밖(type 15) 내용물이 들어 변환에 실패하는 임무 물건. */
function broken(questnum: number): ItemInstance {
  const board = makeItem('i-board', '게시물', NO_FLAGS, [], { type: 15 })
  return questItem('i-broken', '봉투', questnum, { contains: [board] })
}

function ownedDoc(item: ItemInstance, id: string): ObjectInstance {
  const result = toOwnedObject(item, ACTOR_ID, id)
  if (!result.ok) throw new Error('픽스처 변환 실패')
  return result.doc
}

function run(items: ItemInstance[], options: ItemHandlerSetupOptions = {}) {
  const h = setupItemHandler(options)
  h.room.items.push(...items)
  const events = normalizeHandlerEvents(createGetHandler(h.deps)(ALL, ACTOR))
  return { ...h, events, live: h.registry.get(ACTOR_ID)! }
}

function completed(experience: number): ServerEvent {
  return { type: 'quest:completed', source: 'getAll', experience }
}
const HEAVY: ServerEvent = {
  type: 'error',
  code: 'rule_rejected',
  message: HEAVY_MESSAGE,
  correlationId: 'c1',
}

describe('임무 물건이 섞인 모두 줍기', () => {
  it('완료마다 quest:completed → item:gotAll → inventory:added×N → character:stats 한 번 → world:room이다', () => {
    const [first, second] = [questItem('i-1', '가락지', 3), questItem('i-2', '편지', 2)]
    const h = run([first, coin(), second])

    expect(h.events).toEqual([
      completed(EXP_3),
      completed(EXP_2),
      { type: 'item:gotAll', items: ['가락지', '37냥', '편지'], gold: 137 },
      { type: 'inventory:added', item: toInventoryItemView(ownedDoc(first, ID1)), index: 0 },
      { type: 'inventory:added', item: toInventoryItemView(ownedDoc(second, ID2)), index: 1 },
      characterStatsEvent(h.live.character, NOW),
      roomViewFor(h.deps, h.room, ACTOR_ID),
    ])
    for (const event of h.events) expect(serverEventSchema.safeParse(event).success).toBe(true)
  })

  it('금화와 임무 보상을 한 문서에 싣고 물건들 → 캐릭터 꼬리 이동 1회로 표시한다', () => {
    const h = run([questItem('i-1', '가락지', 3), coin(), questItem('i-2', '편지', 2)])

    expect(h.live.character).toMatchObject({
      gold: 137,
      experience: START_EXP + EXP_2 + EXP_3,
      realm: [SHARE_BOTH, SHARE_BOTH, SHARE_BOTH, SHARE_BOTH],
      completedQuests: [2, 3],
    })
    expect(h.marks).toEqual([
      ['objectDirty', ID1],
      ['objectDirty', ID2],
      ['characterRelocating', ACTOR_ID],
    ])
    expect(h.deps.markCharacterDirtyRelocating).toHaveBeenCalledWith(ACTOR_ID, h.live.character)
    expect(h.live.inventory).toHaveLength(2)
    expect(h.room.items).toEqual([])
  })

  it('금화가 없으면 gold는 null이고 스탯은 한 번 나간다', () => {
    const h = run([questItem('i-1', '편지', 2)])

    expect(h.events.map((event) => event.type)).toEqual([
      'quest:completed',
      'item:gotAll',
      'inventory:added',
      'character:stats',
      'world:room',
    ])
    expect(h.events[1]).toEqual({ type: 'item:gotAll', items: ['편지'], gold: null })
    expect(h.live.character.gold).toBe(100)
  })

  it('임무 금화는 금화와 완료를 함께 준다', () => {
    const h = run([coin(2)])

    expect(h.live.character).toMatchObject({ gold: 137, completedQuests: [2] })
    expect(h.live.character.experience).toBe(START_EXP + EXP_2)
    expect(h.marks).toEqual([['characterRelocating', ACTOR_ID]])
  })

  it('같은 번호 둘이면 첫째만 줍고 끝에 무거움 안내를 붙인다', () => {
    const second = questItem('i-2', '편지', 2)
    const h = run([questItem('i-1', '편지', 2), second])

    expect(h.events.filter((event) => event.type === 'quest:completed')).toEqual([completed(EXP_2)])
    expect(h.events.at(-1)).toEqual(HEAVY)
    expect(h.room.items).toEqual([second])
    expect(h.live.character.experience).toBe(START_EXP + EXP_2)
  })

  it('이미 완료한 물건만 있으면 무거움으로 거부하고 상태를 바꾸지 않는다', () => {
    const item = questItem('i-1', '편지', 2)
    const h = run([item], { character: { completedQuests: [2] } })

    expect(h.events).toEqual([HEAVY])
    expect(h.live.character).toMatchObject({ experience: START_EXP, completedQuests: [2] })
    expect(h.live.inventory).toEqual([])
    expect(h.room.items).toEqual([item])
    expect(h.marks).toEqual([])
    expect(h.sendToRoom).not.toHaveBeenCalled()
  })

  it('변환에 실패한 임무 물건은 바닥에 남고 그 번호를 기록하지 않는다', () => {
    const bad = broken(3)
    const h = run([bad, questItem('i-2', '편지', 2)])

    expect(h.live.character.completedQuests).toEqual([2])
    expect(h.live.character.experience).toBe(START_EXP + EXP_2)
    expect(h.events[0]).toEqual(completed(EXP_2))
    expect(h.room.items).toEqual([bad])
  })

  it('변환에 실패한 임무 물건과 일반 물건만 있으면 일반 경로로 줍고 캐릭터를 표시하지 않는다', () => {
    const h = run([broken(3), questItem('i-2', '장검', 0)])

    expect(h.events.map((event) => event.type)).toEqual([
      'item:gotAll',
      'inventory:added',
      'world:room',
    ])
    expect(h.live.character.completedQuests).toBeUndefined()
    expect(h.marks).toEqual([['objectDirty', ID2]])
  })

  it('전투 중이면 전투상태의 체력을 싣고 한 번 재조립한다', () => {
    const h = setupItemHandler()
    h.room.items.push(questItem('i-1', '편지', 2), coin())
    const registerCombat = h.seedCombatState()
    h.deps.combatRegistry.get(ACTOR_ID)!.hpCurrent = 3

    createGetHandler(h.deps)(ALL, ACTOR)

    expect(h.registry.get(ACTOR_ID)?.character).toMatchObject({ hpCurrent: 3, gold: 137 })
    expect(registerCombat).toHaveBeenCalledTimes(1)
  })

  it('관찰자는 item:observed → world:room만 받는다', () => {
    const h = run([questItem('i-1', '편지', 2)])

    expect(receivedBy(h.sendToRoom, OBSERVER_ID).map((event) => event.type)).toEqual([
      'item:observed',
      'world:room',
    ])
  })

  it('완료 준비가 던지면 바닥·라이브·저장 표시를 건드리지 않는다', () => {
    const h = setupItemHandler()
    const items = [questItem('i-1', '편지', 2), coin()]
    h.room.items.push(...items)
    const before = h.registry.get(ACTOR_ID)
    const get = () => {
      throw new Error('준비 실패')
    }
    const deps = { ...h.deps, combatRegistry: { ...h.deps.combatRegistry, get } }

    expect(() => createGetHandler(deps)(ALL, ACTOR)).toThrow('준비 실패')

    expect(h.room.items).toEqual(items)
    expect(h.registry.get(ACTOR_ID)).toBe(before)
    expect(h.marks).toEqual([])
  })

  it('같은 번호의 앞 물건이 변환에 실패하면 뒤 물건도 이번 회차에는 바닥에 남는다', () => {
    const items = [broken(3), questItem('i-2', '편지', 3)]
    const h = run(items)

    expect(h.events).toMatchObject([{ type: 'error', code: 'internal' }])
    expect(h.live.character.completedQuests).toBeUndefined()
    expect(h.room.items).toEqual(items)
  })
})
