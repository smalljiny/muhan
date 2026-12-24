import { describe, it, expect } from 'vitest'
import { maxWeight, SPELL_NO, type Character, type ObjectInstance } from 'shared'
import { CARETAKER } from '../../combat/constants.js'
import { carryState } from '../../items/carryState.js'
import { compareInventoryOrder } from '../../items/inventoryOrder.js'
import {
  makeObjectInstance,
  makeObjectTemplate,
  makeTemplateIndex,
} from '../../items/objectFixtures.testutil.js'
import { MDINVI, MNOCIR, MTALKS, OPERM2, OTEMPP, PDINVI } from '../../world/hexFlags.js'
import { flagsHex, NO_FLAGS } from '../../world/roomFixtures.testutil.js'
import { toInventoryItemView } from '../inventoryView.js'
import { ACTOR_ID, NOW, OBSERVER_ID } from './itemHandler.testutil.js'
import {
  ask,
  BROKEN_ITEM,
  heardBy,
  KEY_ITEM,
  mob,
  NEW_OBJECT_ID,
  observed,
  replied,
  runTalk,
  said,
  setupTalk,
  type TalkSetupOptions,
} from './talk.testutil.js'

/** talk:ask 핸들러 — 키워드 응답 뒤 행동(스펙 §3.11 대조 표 A1~A3·G2~G7)의 응답·관찰·저장 표시. */

const INVISIBLE: Partial<Character> = {
  buffs: { [String(SPELL_NO.SINVIS)]: { until: NOW + 100 } },
}
const GIVEN = { kind: 'given', itemName: '열쇠' } as const

function item(overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({ _id: 'item-1', name: '나막신', weight: 0, ...overrides })
}

function items(count: number): ObjectInstance[] {
  return Array.from({ length: count }, (_, i) => item({ _id: `item-${String(i)}` }))
}

describe('createTalkHandler — 공격(A1, command8.c:903-908)', () => {
  it('적 목록에 행위자를 넣고 본인·관찰자에게 attack을 싣는다', () => {
    const creature = mob()
    const h = setupTalk({ creatures: [creature] })

    expect(h.fire(ask('덤벼'))).toEqual([replied(said('덤벼'), { kind: 'attack' })])
    expect(heardBy(h, OBSERVER_ID)).toEqual([observed('덤벼', said('덤벼'), { kind: 'attack' })])
    h.fire(ask('덤벼'))
    expect(creature.enemies).toEqual([ACTOR_ID])
    expect(h.calls).toEqual([])
  })
})

describe('createTalkHandler — 사회 행동(A2, command8.c:910-927)', () => {
  it('대상 — 본인은 target, 관찰자는 targeted true다 // action.c:79-103', () => {
    const h = runTalk({}, ask('사랑'))

    expect(h.events).toEqual([
      replied(said('사랑'), { kind: 'social', verb: '뽀뽀', perspective: 'target' }),
    ])
    expect(heardBy(h, OBSERVER_ID)).toEqual([
      observed('사랑', said('사랑'), { kind: 'social', verb: '뽀뽀', targeted: true }),
    ])
  })

  it.each([
    { name: 'PINVIS 플레이어 + MDINVI 없는 몬스터', character: INVISIBLE },
    { name: '운영진 PDMINV', character: { class: CARETAKER, dmInvisible: true } },
  ])('못 봄 — $name이면 대상 없이 행동 이름이 부사다 // creature.c:40-46', ({ character }) => {
    const h = runTalk({ character, actorFlags: { [OBSERVER_ID]: flagsHex(PDINVI) } }, ask('사랑'))

    expect(h.events).toEqual([
      replied(said('사랑'), {
        kind: 'social',
        verb: '뽀뽀',
        perspective: 'observer',
        modifier: '뽀뽀',
      }),
    ])
    expect(heardBy(h, OBSERVER_ID)).toEqual([
      observed('사랑', said('사랑'), {
        kind: 'social',
        verb: '뽀뽀',
        targeted: false,
        modifier: '뽀뽀',
      }),
    ])
  })

  it('MDINVI 몬스터는 PINVIS 플레이어를 대상으로 행동한다', () => {
    const creatures = [mob({ flags: flagsHex(MTALKS, MDINVI) })]
    const h = runTalk({ creatures, character: INVISIBLE }, ask('사랑'))

    expect(h.events).toMatchObject([{ action: { perspective: 'target' } }])
  })

  it('대상 없음 — 본인·관찰자 모두 대상 없는 줄이고 modifier 키가 없다', () => {
    const h = runTalk({}, ask('구경'))

    expect(h.events).toEqual([
      replied(said('구경'), { kind: 'social', verb: '보아', perspective: 'observer' }),
    ])
    expect(heardBy(h, OBSERVER_ID)).toEqual([
      observed('구경', said('구경'), { kind: 'social', verb: '보아', targeted: false }),
    ])
  })

  it('MNOCIR 몬스터는 응답만 한다 // action.c:58-61', () => {
    const h = runTalk({ creatures: [mob({ flags: flagsHex(MTALKS, MNOCIR) })] }, ask('사랑'))

    expect(h.events).toEqual([replied(said('사랑'))])
    expect(heardBy(h, OBSERVER_ID)).toEqual([observed('사랑', said('사랑'))])
  })
})

describe('createTalkHandler — 행동 없는 응답', () => {
  it.each([{ name: 'G2 action null // command8.c:975-976', keyword: '안녕' }])(
    '$name — 응답 줄만이고 몬스터가 그대로다',
    ({ keyword }) => {
      const creature = mob({ mpcur: 20, mpmax: 20 })
      const before = structuredClone(creature)
      const h = runTalk({ creatures: [creature] }, ask(keyword))

      expect(h.events).toEqual([replied(said(keyword))])
      expect(heardBy(h, OBSERVER_ID)).toEqual([observed(keyword, said(keyword))])
      expect(creature).toEqual(before)
      expect(h.calls).toEqual([])
    },
  )
})

/** 열쇠(무게 1)를 받으면 무게 한도를 `over`만큼 넘는 소지품. */
function loadedInventory(over: number): ObjectInstance[] {
  const live = setupTalk().registry.get(ACTOR_ID)
  if (live === undefined) throw new Error('행위자 엔트리가 없다')
  return [item({ weight: maxWeight(carryState(live, NO_FLAGS).context) - 1 + over })]
}

describe('createTalkHandler — 주기 거부(G3·G5·G6)', () => {
  const rows: readonly {
    readonly name: string
    readonly options?: TalkSetupOptions
    readonly keyword: string
    readonly reason: 'noTemplate' | 'full' | 'questItem'
  }[] = [
    { name: 'G3 템플릿 없음 // command8.c:1007-1008', keyword: '유령', reason: 'noTemplate' },
    {
      name: 'G5 개수 151 // command8.c:982-985',
      options: { inventory: items(151) },
      keyword: '열쇠',
      reason: 'full',
    },
    {
      name: 'G5 무게 한도 + 1 // command8.c:982-985',
      options: { inventory: loadedInventory(1) },
      keyword: '열쇠',
      reason: 'full',
    },
    {
      name: 'G6 완료한 임무 아이템 // command8.c:988-992',
      options: { character: { completedQuests: [6] } },
      keyword: '비급',
      reason: 'questItem',
    },
  ]

  it.each(rows)('$name — 본인만 거부를 보고 상태가 그대로다', ({ options, keyword, reason }) => {
    const h = runTalk(options, ask(keyword))

    expect(h.events).toEqual([replied(said(keyword), { kind: 'giveRefused', reason })])
    expect(heardBy(h, OBSERVER_ID)).toEqual([observed(keyword, said(keyword))])
    expect(h.registry.get(ACTOR_ID)).toBe(h.before)
    expect(h.calls).toEqual([])
    expect(h.marks).toEqual([])
    expect(h.logError).not.toHaveBeenCalled()
  })

  it.each([
    { name: '개수 150', inventory: items(150) },
    { name: '무게 한도와 같음', inventory: loadedInventory(0) },
  ])('G5 경계 — $name이면 받는다', ({ inventory }) => {
    expect(runTalk({ inventory }, ask('열쇠')).events.at(-1)).toEqual(replied(said('열쇠'), GIVEN))
  })
})

describe('createTalkHandler — 주기 성공(G4·G7, command8.c:1001-1005)', () => {
  it('본인에게 [inventory:added, talk:replied{given}], 관찰자에게 given을 보낸다', () => {
    const h = runTalk({}, ask('열쇠'))
    const doc = h.registry.get(ACTOR_ID)?.inventory[0]
    if (doc === undefined) throw new Error('받은 아이템이 소지품에 없다')

    expect(h.events).toEqual([
      { type: 'inventory:added', item: toInventoryItemView(doc), index: 0 },
      replied(said('열쇠'), GIVEN),
    ])
    expect(heardBy(h, OBSERVER_ID)).toEqual([observed('열쇠', said('열쇠'), GIVEN)])
  })

  it('register → 아이템 저장 표시 1회뿐이고 통지는 그 뒤에 보낸다', () => {
    const h = setupTalk()
    let callsAtSend: readonly string[] = []
    h.sendToRoom.mockImplementation(() => {
      callsAtSend = [...h.calls]
    })

    h.fire(ask('열쇠'))

    expect(h.calls).toEqual([`register:${ACTOR_ID}`, `objectDirty:${NEW_OBJECT_ID}`])
    expect(callsAtSend).toEqual(h.calls)
    expect(h.marks).toEqual([['objectDirty', NEW_OBJECT_ID]])
    expect(h.markObjectDirty.mock.calls[0]?.[0]).toBe(h.registry.get(ACTOR_ID)?.inventory[0])
  })

  it('템플릿 값을 그대로 가진 행위자 소유의 새 문서다(플래그 전이 없음)', () => {
    const flags = flagsHex(OPERM2, OTEMPP)
    const templates = makeTemplateIndex([
      makeObjectTemplate({ objnum: KEY_ITEM, name: '열쇠', shotscur: 7, shotsmax: 9, flags }),
    ])
    const h = runTalk({ templates }, ask('열쇠'))

    expect(h.registry.get(ACTOR_ID)?.inventory).toMatchObject([
      {
        _id: NEW_OBJECT_ID,
        shotscur: 7,
        shotsmax: 9,
        flags,
        owner: { type: 'character', id: ACTOR_ID },
        equipped: false,
        contains: [],
      },
    ])
  })

  it('소지품 순서 위치에 들어가고 index가 그 위치다', () => {
    const inventory = [item({ _id: 'a', name: '가락지' }), item({ _id: 'b', name: '하늘검' })]
    const h = runTalk({ inventory }, ask('열쇠'))

    const after = h.registry.get(ACTOR_ID)?.inventory ?? []
    expect(after.map((o) => o.name)).toEqual(['가락지', '열쇠', '하늘검'])
    expect([...after].sort(compareInventoryOrder)).toEqual(after)
    expect(h.events[0]).toMatchObject({ type: 'inventory:added', index: 1 })
  })

  it('G4 ORENCH 아이템은 deps의 굴림으로 인챈트한다 // command8.c:979-980', () => {
    const h = runTalk({ roll: 99 }, ask('보검'))

    expect(h.rng.mock.calls).toEqual([[1, 100]])
    expect(h.registry.get(ACTOR_ID)?.inventory).toMatchObject([{ adjustment: 3, pdice: 4 }])
  })

  it('저장 스키마를 어기는 아이템이면 로그 1건과 error{internal}이고 상태가 그대로다', () => {
    const h = runTalk({}, ask('파편'))

    expect(h.events).toMatchObject([{ type: 'error', code: 'internal', correlationId: 'k1' }])
    expect(h.logError).toHaveBeenCalledTimes(1)
    expect(h.logError.mock.calls[0]?.[0]).toMatchObject({
      actorId: ACTOR_ID,
      objectId: BROKEN_ITEM,
    })
    expect(h.registry.get(ACTOR_ID)).toBe(h.before)
    expect(h.calls).toEqual([])
    expect(h.sendToRoom).not.toHaveBeenCalled()
  })

  it('없는 번호와 같은 몬스터에게 거듭 물어 여러 번 받을 수 있다', () => {
    const h = setupTalk()

    h.fire(ask('열쇠'))
    h.fire(ask('유령'))
    h.fire(ask('열쇠'))

    expect(h.registry.get(ACTOR_ID)?.inventory.map((o) => o.name)).toEqual(['열쇠', '열쇠'])
  })
})
