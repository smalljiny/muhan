import { describe, it, expect } from 'vitest'
import { maxWeight, type ObjectInstance } from 'shared'
import { carryState } from '../../items/carryState.js'
import { ORENCH } from '../../items/flags.js'
import {
  makeObjectInstance,
  makeObjectTemplate,
  makeTemplateIndex,
} from '../../items/objectFixtures.testutil.js'
import { flagsHex, NO_FLAGS } from '../../world/roomFixtures.testutil.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { toInventoryItemView } from '../inventoryView.js'
import { ACTOR_ID, NOW, OBSERVER_ID } from './itemHandler.testutil.js'
import {
  ask,
  entry,
  heardBy,
  MOB_FILE,
  NEW_OBJECT_ID,
  observed,
  replied,
  said,
  setupTalk,
  type TalkSetupOptions,
} from './talk.testutil.js'

/**
 * 대화로 받는 임무 물건(quest-completion-rewards 스펙 §3.3·§3.4) — 오라클 `command8.c:977-1003`. 처음이면 물건을
 * 받고 완료 기록·보상을 함께 확정하고, 이미 완료했으면 본인에게만 거부를 알린다.
 */

/** 원본 `quest_exp`의 6번 값과 영역 몫. 픽스처 시작 경험치는 50이다. */
const QUEST_NO = 6
const QUEST_EXP = 8000
const QUEST_SHARE = 888
const QUEST_REALM = [QUEST_SHARE, QUEST_SHARE, QUEST_SHARE, QUEST_SHARE]
const START_EXP = 50

const KEYWORD = '비급'
const WEIGHT = 1
const [PLAIN, QUEST, NEGATIVE, BROKEN, ENCHANT] = [401, 402, 403, 404, 405]

const templates = makeTemplateIndex([
  makeObjectTemplate({ objnum: PLAIN, name: '비급', weight: WEIGHT }),
  makeObjectTemplate({ objnum: QUEST, name: '비급', weight: WEIGHT, questnum: QUEST_NO }),
  makeObjectTemplate({ objnum: NEGATIVE, name: '비급', weight: WEIGHT, questnum: -1 }),
  // 저장 스키마의 type 상한(14)을 넘는 임무 물건.
  makeObjectTemplate({ objnum: BROKEN, name: '비급', questnum: QUEST_NO, type: 99 }),
  makeObjectTemplate({
    objnum: ENCHANT,
    name: '비급',
    questnum: QUEST_NO,
    pdice: 1,
    flags: flagsHex(ORENCH),
  }),
])

const DONE: TalkSetupOptions = { character: { completedQuests: [QUEST_NO] } }

/** `objectId`를 주는 몬스터에게 말을 거는 한 판. */
function setup(objectId: number = QUEST, options: TalkSetupOptions = {}) {
  const corpus = new Map([[MOB_FILE, [entry(KEYWORD, { kind: 'give', objectId })]]])
  const h = setupTalk({ templates, corpus, ...options })
  return { ...h, before: h.registry.get(ACTOR_ID) }
}

/** 거부·실패 — 라이브 엔트리 참조가 그대로이고 등록·표시가 없다. */
function expectUnchanged(h: ReturnType<typeof setup>): void {
  expect(h.registry.get(ACTOR_ID)).toBe(h.before)
  expect(h.calls).toEqual([])
  expect(h.marks).toEqual([])
}

/** 임무 물건(무게 1)을 받으면 무게 한도를 1만큼 넘는 소지품. */
function overloaded(): ObjectInstance[] {
  const live = setup().before
  if (live === undefined) throw new Error('행위자 엔트리가 없다')
  const weight = maxWeight(carryState(live, NO_FLAGS).context) - WEIGHT + 1
  return [makeObjectInstance({ weight, owner: { type: 'character', id: ACTOR_ID } })]
}

describe('대화 임무 물건 — 처음 받음', () => {
  it('inventory:added → talk:replied → quest:completed → character:stats 순서다', () => {
    const h = setup()

    const events = h.fire(ask(KEYWORD))

    const live = h.registry.get(ACTOR_ID)!
    expect(live.inventory).toMatchObject([{ _id: NEW_OBJECT_ID, name: '비급', questnum: QUEST_NO }])
    expect(events).toEqual([
      { type: 'inventory:added', item: toInventoryItemView(live.inventory[0]!), index: 0 },
      replied(said(KEYWORD), { kind: 'given', itemName: '비급' }),
      { type: 'quest:completed', source: 'talk', experience: QUEST_EXP },
      characterStatsEvent(live.character, NOW),
    ])
    expect(live.character).toMatchObject({
      experience: START_EXP + QUEST_EXP,
      realm: QUEST_REALM,
      completedQuests: [QUEST_NO],
    })
  })

  it('register → 물건 → 캐릭터 꼬리 이동 순서로 한 번씩이다', () => {
    const h = setup()

    h.fire(ask(KEYWORD))

    expect(h.calls).toEqual([
      `register:${ACTOR_ID}`,
      `objectDirty:${NEW_OBJECT_ID}`,
      `characterRelocating:${ACTOR_ID}`,
    ])
    expect(h.marks).toHaveLength(2)
    expect(h.deps.markCharacterDirtyRelocating).toHaveBeenCalledWith(
      ACTOR_ID,
      h.registry.get(ACTOR_ID)!.character,
    )
  })

  it('은신을 푼 엔트리에 완료를 확정한다', () => {
    const h = setup(QUEST, { character: { hidden: { until: NOW + 100 } } })

    h.fire(ask(KEYWORD))

    expect(h.registry.get(ACTOR_ID)?.character).toMatchObject({
      hidden: null,
      completedQuests: [QUEST_NO],
    })
  })

  it('전투 중이면 전투상태의 체력을 문서에 싣고 오른 영역으로 재조립한다', () => {
    const h = setup()
    const registerCombat = h.seedCombatState()
    h.deps.combatRegistry.get(ACTOR_ID)!.hpCurrent = 3

    h.fire(ask(KEYWORD))

    expect(h.registry.get(ACTOR_ID)?.character.hpCurrent).toBe(3)
    expect(registerCombat).toHaveBeenCalledTimes(1)
    expect(h.deps.combatRegistry.get(ACTOR_ID)).toMatchObject({ hpCurrent: 3, realm: QUEST_REALM })
  })

  it('관찰자는 일반 주기와 같은 통지를 받고 완료는 듣지 않는다', () => {
    const quest = setup()
    const plain = setup(PLAIN)

    quest.fire(ask(KEYWORD))
    plain.fire(ask(KEYWORD))

    const received = heardBy(quest, OBSERVER_ID)
    expect(received).toEqual([
      observed(KEYWORD, said(KEYWORD), { kind: 'given', itemName: '비급' }),
    ])
    expect(received).toEqual(heardBy(plain, OBSERVER_ID))
  })
})

describe('대화 임무 물건 — 거부와 실패(상태 불변)', () => {
  it('이미 완료했으면 본인만 거부를 보고 상태·표시가 그대로다', () => {
    const h = setup(QUEST, DONE)

    expect(h.fire(ask(KEYWORD))).toEqual([
      replied(said(KEYWORD), { kind: 'giveRefused', reason: 'questItem' }),
    ])
    expect(heardBy(h, OBSERVER_ID)).toEqual([observed(KEYWORD, said(KEYWORD))])
    expectUnchanged(h)
  })

  it.each([
    { label: '완료', options: DONE },
    { label: '미완료', options: {} },
  ])('$label여도 무게 초과가 임무 판정보다 먼저다 // command8.c:982-992', ({ options }) => {
    const h = setup(QUEST, { ...options, inventory: overloaded() })

    expect(h.fire(ask(KEYWORD))).toEqual([
      replied(said(KEYWORD), { kind: 'giveRefused', reason: 'full' }),
    ])
    expectUnchanged(h)
  })

  it.each([
    { label: '완료', options: DONE, action: { kind: 'giveRefused', reason: 'questItem' } as const },
    { label: '미완료', options: {}, action: { kind: 'given', itemName: '비급' } as const },
  ])('$label여도 인챈트를 한 번 굴린다 // command8.c:979-980', ({ options, action }) => {
    const h = setup(ENCHANT, options)

    expect(h.fire(ask(KEYWORD))).toContainEqual(replied(said(KEYWORD), action))

    expect(h.rng.mock.calls).toEqual([[1, 100]])
  })

  it('소유 문서로 바꾸지 못하면 error{internal}이고 완료를 기록하지 않는다', () => {
    const h = setup(BROKEN)

    expect(h.fire(ask(KEYWORD))).toMatchObject([{ type: 'error', code: 'internal' }])
    expect(h.logError).toHaveBeenCalledTimes(1)
    expect(h.sendToRoom).not.toHaveBeenCalled()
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

    expect(() => h.fire(ask(KEYWORD), { combatRegistry })).toThrow('준비 실패')

    expect(h.sendToRoom).not.toHaveBeenCalled()
    expectUnchanged(h)
  })
})

describe('임무가 아닌 주기 — 완료 단계를 쓰지 않는다', () => {
  it.each([
    { label: '일반 물건', objectId: PLAIN },
    { label: '음수 임무 번호 물건', objectId: NEGATIVE },
  ])('$label은 캐릭터를 표시하지 않고 완료 이벤트가 없다', ({ objectId }) => {
    const h = setup(objectId)
    const registerCombat = h.seedCombatState()

    expect(h.fire(ask(KEYWORD)).map((event) => event.type)).toEqual([
      'inventory:added',
      'talk:replied',
    ])
    expect(h.calls).toEqual([`register:${ACTOR_ID}`, `objectDirty:${NEW_OBJECT_ID}`])
    expect(h.registry.get(ACTOR_ID)?.character).toBe(h.before?.character)
    expect(registerCombat).not.toHaveBeenCalled()
  })
})
