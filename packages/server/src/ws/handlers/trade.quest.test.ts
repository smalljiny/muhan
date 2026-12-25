import { describe, it, expect } from 'vitest'
import { serverEventSchema, TRADE_TEXT } from 'shared'
import { makeObjectTemplate, makeTemplateIndex } from '../../items/objectFixtures.testutil.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { toInventoryItemView } from '../inventoryView.js'
import { ACTOR_ID, NOW, OBSERVER_ID, receivedBy } from './itemHandler.testutil.js'
import {
  carryFor,
  fang,
  ginseng,
  GINSENG_ID,
  NEW_OBJECT_ID,
  QUEST_REWARD,
  rejected,
  REWARD,
  setupTrade,
  TEMPLATES,
  trader,
  TRADER_NAME,
  type TradeSetupOptions,
} from './trade.testutil.js'

/**
 * 임무 보상 교환(quest-completion-rewards 스펙 §3.3·§3.4) — 오라클 `command10.c:758-785`. 처음이면 소지품 교체와
 * 완료 기록·보상을 함께 확정하고, 이미 완료했으면 내놓은 물건을 그대로 둔 채 거부한다.
 */

/** 원본 `quest_exp`의 5번 값과 영역 몫. 픽스처 시작 경험치는 50이다. */
const QUEST_NO = 5
const QUEST_EXP = 5000
const QUEST_SHARE = 555
const QUEST_REALM = [QUEST_SHARE, QUEST_SHARE, QUEST_SHARE, QUEST_SHARE]
const START_EXP = 50

function setup(options: TradeSetupOptions = {}) {
  const h = setupTrade({ creatures: [trader({ carry: carryFor(QUEST_REWARD) })], ...options })
  return { ...h, before: h.registry.get(ACTOR_ID) }
}

/** 거부·실패 — 라이브 엔트리 참조가 그대로이고 등록·표시·방 전송이 없다. */
function expectUnchanged(h: ReturnType<typeof setup>): void {
  expect(h.registry.get(ACTOR_ID)).toBe(h.before)
  expect(h.calls).toEqual([])
  expect(h.marks).toEqual([])
  expect(h.sendToRoom).not.toHaveBeenCalled()
}

describe('임무 보상 교환 — 처음 받음', () => {
  it('소지품 교체 → item:traded → quest:completed → character:stats 순서다', () => {
    const h = setup()

    const events = h.fire()

    const live = h.registry.get(ACTOR_ID)!
    expect(live.inventory).toMatchObject([{ _id: NEW_OBJECT_ID, name: '낙석비전' }])
    expect(events).toEqual([
      { type: 'inventory:removed', ids: [GINSENG_ID] },
      { type: 'inventory:added', item: toInventoryItemView(live.inventory[0]!), index: 0 },
      { type: 'item:traded', traderName: TRADER_NAME, itemName: '산삼', rewardName: '낙석비전' },
      { type: 'quest:completed', source: 'trade', experience: QUEST_EXP },
      characterStatsEvent(live.character, NOW),
    ])
    for (const event of events) expect(serverEventSchema.safeParse(event).success).toBe(true)
    expect(live.character).toMatchObject({
      experience: START_EXP + QUEST_EXP,
      realm: QUEST_REALM,
      completedQuests: [QUEST_NO],
    })
  })

  it('register → 보상 → 캐릭터 꼬리 이동 → 내놓은 물건 삭제 순서로 한 번씩이다', () => {
    const h = setup()

    h.fire()

    expect(h.calls).toEqual([
      `register:${ACTOR_ID}`,
      `objectDirty:${NEW_OBJECT_ID}`,
      `characterRelocating:${ACTOR_ID}`,
      `objectDeleted:${GINSENG_ID}`,
    ])
    expect(h.marks).toHaveLength(3)
    expect(h.deps.markCharacterDirtyRelocating).toHaveBeenCalledWith(
      ACTOR_ID,
      h.registry.get(ACTOR_ID)!.character,
    )
  })

  it('전투 중이면 전투상태의 체력을 문서에 싣고 오른 영역으로 재조립한다', () => {
    const h = setup()
    const registerCombat = h.seedCombatState()
    h.deps.combatRegistry.get(ACTOR_ID)!.hpCurrent = 3

    h.fire()

    expect(h.registry.get(ACTOR_ID)?.character.hpCurrent).toBe(3)
    expect(registerCombat).toHaveBeenCalledTimes(1)
    expect(h.deps.combatRegistry.get(ACTOR_ID)).toMatchObject({ hpCurrent: 3, realm: QUEST_REALM })
  })

  it('관찰자는 일반 교환과 같은 통지를 받고 완료는 듣지 않는다', () => {
    const quest = setup()
    const plain = setupTrade()

    quest.fire()
    plain.fire()

    const received = receivedBy(quest.sendToRoom, OBSERVER_ID)
    expect(received.map((event) => event.type)).toEqual(['item:tradeObserved'])
    expect(received).toEqual(receivedBy(plain.sendToRoom, OBSERVER_ID))
  })
})

describe('임무 보상 교환 — 거부와 실패(상태 불변)', () => {
  it('이미 완료했으면 원문으로 거부하고 내놓은 물건을 그대로 둔다', () => {
    const h = setup({ character: { completedQuests: [QUEST_NO] } })

    expect(TRADE_TEXT.questReward).toBe('당신은 이미 임무를 완수했습니다.')
    expect(h.fire()).toEqual(rejected('당신은 이미 임무를 완수했습니다.'))
    expectUnchanged(h)
  })

  it('보상을 소유 문서로 바꾸지 못하면 error{internal}이고 완료를 기록하지 않는다', () => {
    const templates = makeTemplateIndex([
      ...TEMPLATES.values(),
      // 저장 스키마의 type 상한(14)을 넘는 임무 보상.
      makeObjectTemplate({ objnum: QUEST_REWARD, name: '낙석비전', questnum: QUEST_NO, type: 99 }),
    ])
    const h = setup({ templates })

    expect(h.fire()).toMatchObject([{ type: 'error', code: 'internal', correlationId: 't1' }])
    expect(h.logError).toHaveBeenCalledTimes(1)
    expectUnchanged(h)
  })

  it('완료 준비가 던지면 소지품·라이브·저장 표시를 건드리지 않는다', () => {
    const h = setup()
    const combatRegistry = {
      ...h.deps.combatRegistry,
      get: () => {
        throw new Error('준비 실패')
      },
    }

    expect(() => h.fire(undefined, { combatRegistry })).toThrow('준비 실패')

    expectUnchanged(h)
  })
})

describe('임무가 아닌 교환 — 완료 단계를 쓰지 않는다', () => {
  it.each([
    { label: '일반 보상', questnum: 0 },
    { label: '음수 임무 번호 보상', questnum: -1 },
  ])('$label은 캐릭터를 표시하지 않고 완료 이벤트가 없다', ({ questnum }) => {
    const templates = makeTemplateIndex([
      ...TEMPLATES.values(),
      makeObjectTemplate({ objnum: REWARD, name: '비약', questnum }),
    ])
    const h = setup({ templates, creatures: [trader()] })
    const registerCombat = h.seedCombatState()

    expect(h.fire().map((event) => event.type)).toEqual([
      'inventory:removed',
      'inventory:added',
      'item:traded',
    ])
    expect(h.calls).toEqual([
      `register:${ACTOR_ID}`,
      `objectDirty:${NEW_OBJECT_ID}`,
      `objectDeleted:${GINSENG_ID}`,
    ])
    expect(h.registry.get(ACTOR_ID)?.character).toBe(h.before?.character)
    expect(registerCombat).not.toHaveBeenCalled()
  })

  it('줄 것이 없는 교환도 캐릭터를 표시하지 않는다', () => {
    const kept = fang()
    const h = setup({
      inventory: [ginseng(), kept],
      creatures: [trader({ carry: carryFor(0) })],
    })

    h.fire()

    expect(h.calls).toEqual([`register:${ACTOR_ID}`, `objectDeleted:${GINSENG_ID}`])
    expect(h.registry.get(ACTOR_ID)?.inventory).toEqual([kept])
  })
})
