import { describe, it, expect } from 'vitest'
import { serverEventSchema, SPELL_NO, TRADE_TEXT, type ClientCommand } from 'shared'
import { compareInventoryOrder } from '../../items/inventoryOrder.js'
import { ONAMED } from '../../items/renameRemember.js'
import { MINVIS, MTRADE, OINVIS, OPERM2, OTEMPP, PDINVI, PINVIS } from '../../world/hexFlags.js'
import { flagsHex, NO_FLAGS } from '../../world/roomFixtures.testutil.js'
import { makeObjectTemplate, makeTemplateIndex } from '../../items/objectFixtures.testutil.js'
import { toInventoryItemView } from '../inventoryView.js'
import { ACTOR, ACTOR_ID, NOW, OBSERVER_ID, SEER_ID, receivedBy } from './itemHandler.testutil.js'
import { createTradeHandler } from './trade.js'
import {
  ACTOR_NAME,
  BROKEN_REWARD,
  carryFor,
  fang,
  FANG_ID,
  GINSENG,
  ginseng,
  GINSENG_ID,
  MISSING,
  NEW_OBJECT_ID,
  QUEST_REWARD,
  rejected,
  REWARD,
  setupTrade,
  TEMPLATES,
  TRADE,
  trader,
  TRADER_NAME,
  type TradeSetupOptions,
} from './trade.testutil.js'

/**
 * item:trade 핸들러 — 스펙 §3.5 단계 0~8과 §3.10 대조 표 T3~T13의 응답·마킹. 일치 칸·닳음 문턱은
 * `items/trade.test.ts`가 고정한다.
 */

type Harness = ReturnType<typeof setupTrade>

const DETECT = { buffs: { [String(SPELL_NO.SDINVI)]: { until: NOW + 100 } } }
const OBSERVED = {
  type: 'item:tradeObserved',
  actor: { characterId: ACTOR_ID, name: ACTOR_NAME },
  traderName: TRADER_NAME,
  itemName: '산삼',
}

function run(options: TradeSetupOptions = {}, command: ClientCommand = TRADE) {
  const h = setupTrade(options)
  const before = h.registry.get(ACTOR_ID)
  const events = h.fire(command)
  for (const event of events) expect(serverEventSchema.safeParse(event).success).toBe(true)
  return { ...h, before, events }
}

/** 거부·오류 경로 — 라이브 엔트리 참조가 그대로이고 register·마킹·방 전송이 없다. */
function expectUntouched(h: Harness & { before: unknown }): void {
  expect(h.registry.get(ACTOR_ID)).toBe(h.before)
  expect(h.calls).toEqual([])
  expect(h.marks).toEqual([])
  expect(h.sendToRoom).not.toHaveBeenCalled()
}

interface RejectRow {
  readonly name: string
  readonly options?: TradeSetupOptions
  readonly command?: Partial<typeof TRADE>
  readonly message: string
}

const REJECT_ROWS: readonly RejectRow[] = [
  {
    name: 'T3 몬스터 없음 // command10.c:687-693',
    options: { creatures: [] },
    message: TRADE_TEXT.notHere,
  },
  {
    name: 'T3 같은 이름 사람만 있음 // command10.c:687-693',
    command: { trader: '관찰자' },
    message: TRADE_TEXT.notHere,
  },
  {
    name: 'T3 MINVIS 몬스터 + PDINVI 없음 // command10.c:687-693',
    options: { creatures: [trader({ flags: flagsHex(MINVIS) })] },
    message: TRADE_TEXT.notHere,
  },
  {
    name: 'T3 몬스터 서수 99 // command10.c:687-693',
    command: { traderOrdinal: 99 },
    message: TRADE_TEXT.notHere,
  },
  {
    name: 'T4 MTRADE 없음, 아이템도 없음 — T5보다 먼저 // command10.c:695-699',
    options: { creatures: [trader({ flags: NO_FLAGS })], inventory: [] },
    message: TRADE_TEXT.notTrader(TRADER_NAME),
  },
  {
    name: 'T5 착용 중 아이템만 일치 // command10.c:701-707',
    options: { inventory: [ginseng({ equipped: true, slot: 0 })] },
    message: TRADE_TEXT.notCarried,
  },
  {
    name: 'T5 OINVIS 아이템 + PDINVI 없음 // command10.c:701-707',
    options: { inventory: [ginseng({ flags: flagsHex(OINVIS) })] },
    message: TRADE_TEXT.notCarried,
  },
  {
    name: 'T5 아이템 서수 99 // command10.c:701-707',
    command: { ordinal: 99 },
    message: TRADE_TEXT.notCarried,
  },
  {
    name: 'T6 ONAMED 아이템 — T7보다 먼저 // command10.c:709-712',
    options: {
      inventory: [ginseng({ flags: flagsHex(ONAMED) })],
      creatures: [trader({ carry: Array<number>(10).fill(0) })],
    },
    message: TRADE_TEXT.named,
  },
  {
    name: 'T7 원하는 칸이 모두 0 // command10.c:714-731',
    options: { creatures: [trader({ carry: Array<number>(10).fill(0) })] },
    message: TRADE_TEXT.noStock(TRADER_NAME),
  },
  {
    name: 'T9 일치 칸 없음 // command10.c:743-744',
    options: { inventory: [fang()] },
    command: { target: '이빨' },
    message: TRADE_TEXT.notWanted(TRADER_NAME),
  },
  {
    name: 'T9 닳은 아이템 // command10.c:743-744',
    options: { inventory: [ginseng({ shotscur: 10 })] },
    message: TRADE_TEXT.notWanted(TRADER_NAME),
  },
  {
    name: 'T12 자리 이미 완료한 임무 보상 // command10.c:758-761',
    options: {
      creatures: [trader({ carry: carryFor(QUEST_REWARD) })],
      character: { completedQuests: [5] },
    },
    message: TRADE_TEXT.questReward,
  },
]

describe('createTradeHandler — 거부', () => {
  it.each(REJECT_ROWS)('$name', ({ options, command, message }) => {
    const h = run(options, { ...TRADE, ...command })

    expect(h.events).toEqual(rejected(message))
    expectUntouched(h)
    expect(h.logError).not.toHaveBeenCalled()
  })

  it('id가 없으면 correlationId 없이 거부한다', () => {
    const h = run({ creatures: [] }, { type: 'item:trade', target: '산삼', trader: TRADER_NAME })

    expect(h.events).toEqual([
      { type: 'error', code: 'rule_rejected', message: TRADE_TEXT.notHere },
    ])
  })
})

describe('createTradeHandler — 내부 오류', () => {
  it('행위자가 라이브에 없으면 error{internal}이다', () => {
    const h = run({ registered: false })

    expect(h.events).toMatchObject([{ type: 'error', code: 'internal', correlationId: 't1' }])
    expectUntouched(h)
  })

  it('T11 보상 템플릿이 없으면 로그 1건과 error{internal}이고 상태가 그대로다 // command10.c:756', () => {
    const h = run({ creatures: [trader({ carry: carryFor(MISSING) })] })

    expect(h.events).toMatchObject([{ type: 'error', code: 'internal', correlationId: 't1' }])
    expect(h.logError).toHaveBeenCalledTimes(1)
    expect(h.logError.mock.calls[0]?.[0]).toMatchObject({
      actorId: ACTOR_ID,
      rewardObjnum: MISSING,
    })
    expectUntouched(h)
  })

  it('보상이 저장 스키마를 어기면 로그 1건과 error{internal}이고 상태가 그대로다', () => {
    const h = run({ creatures: [trader({ carry: carryFor(BROKEN_REWARD) })] })

    expect(h.events).toMatchObject([{ type: 'error', code: 'internal', correlationId: 't1' }])
    expect(h.logError).toHaveBeenCalledTimes(1)
    expectUntouched(h)
  })

  it('다른 명령이면 undefined를 돌려준다', () => {
    const h = setupTrade()

    expect(createTradeHandler(h.deps)({ type: 'item:drop', target: '산삼' }, ACTOR)).toBeUndefined()
  })
})

describe('createTradeHandler — T10 줄 것 없음(command10.c:746-755)', () => {
  it('내놓은 아이템만 사라지고 rewardName이 null이다', () => {
    const kept = fang()
    const h = run({
      inventory: [ginseng(), kept],
      creatures: [trader({ carry: carryFor(0) })],
    })

    expect(h.events).toEqual([
      { type: 'inventory:removed', ids: [GINSENG_ID] },
      { type: 'item:traded', traderName: TRADER_NAME, itemName: '산삼', rewardName: null },
    ])
    expect(h.registry.get(ACTOR_ID)?.inventory).toEqual([kept])
    expect(h.calls).toEqual([`register:${ACTOR_ID}`, `objectDeleted:${GINSENG_ID}`])
    expect(receivedBy(h.sendToRoom, OBSERVER_ID)).toEqual([OBSERVED])
  })
})

describe('createTradeHandler — T13 보상(command10.c:762-772)', () => {
  it('본인에게 [inventory:removed, inventory:added, item:traded] 순서로 돌려준다', () => {
    const h = run()

    const doc = h.registry.get(ACTOR_ID)?.inventory[0]
    if (doc === undefined) throw new Error('보상이 소지품에 없다')
    expect(h.events).toEqual([
      { type: 'inventory:removed', ids: [GINSENG_ID] },
      { type: 'inventory:added', item: toInventoryItemView(doc), index: 0 },
      { type: 'item:traded', traderName: TRADER_NAME, itemName: '산삼', rewardName: '비약' },
    ])
  })

  it('보상은 템플릿 값을 그대로 가진 행위자 소유의 새 문서다(플래그 전이 없음)', () => {
    const flags = flagsHex(OPERM2, OTEMPP)
    const templates = makeTemplateIndex([
      ...TEMPLATES.values(),
      makeObjectTemplate({ objnum: REWARD, name: '비약', shotscur: 7, shotsmax: 9, flags }),
    ])
    const h = run({ templates })

    expect(h.registry.get(ACTOR_ID)?.inventory).toMatchObject([
      {
        _id: NEW_OBJECT_ID,
        name: '비약',
        shotscur: 7,
        shotsmax: 9,
        flags,
        owner: { type: 'character', id: ACTOR_ID },
        equipped: false,
        contains: [],
      },
    ])
  })

  it('register → 보상 upsert → 내놓은 툼스톤 순서로 한 번씩이고 다른 마킹이 없다', () => {
    const h = run()

    expect(h.calls).toEqual([
      `register:${ACTOR_ID}`,
      `objectDirty:${NEW_OBJECT_ID}`,
      `objectDeleted:${GINSENG_ID}`,
    ])
    expect(h.marks).toEqual([
      ['objectDirty', NEW_OBJECT_ID],
      ['objectDeleted', GINSENG_ID],
    ])
  })

  it('캐릭터 문서와 은신 상태, 몬스터는 그대로다', () => {
    const mob = trader()
    const mobBefore = structuredClone(mob)
    const h = run({ creatures: [mob], character: { hidden: { until: NOW + 1000 } } })

    expect(h.registry.get(ACTOR_ID)?.character).toBe(h.before?.character)
    expect(h.registry.get(ACTOR_ID)?.character.hidden).toEqual({ until: NOW + 1000 })
    expect(mob).toEqual(mobBefore)
    expect(h.now).toHaveBeenCalledTimes(1)
  })

  it('보상은 인벤 순서 위치에 들어가고 index가 그 위치다', () => {
    const [first, last] = [
      fang({ _id: '650000000000000000000ab1', name: '가락지' }),
      fang({ _id: '650000000000000000000ab2', name: '하늘검' }),
    ]
    const h = run({ inventory: [first, ginseng(), last] })

    const inventory = h.registry.get(ACTOR_ID)?.inventory ?? []
    expect(inventory.map((o) => o.name)).toEqual(['가락지', '비약', '하늘검'])
    expect([...inventory].sort(compareInventoryOrder)).toEqual(inventory)
    expect(h.events[1]).toMatchObject({ type: 'inventory:added', index: 1 })
  })

  it('서수 1은 첫째, 서수 2는 둘째 같은 이름 아이템을 내놓는다', () => {
    const pair = [ginseng(), ginseng({ _id: FANG_ID, adjustment: 1 })]

    const first = run({ inventory: pair }, { ...TRADE, ordinal: 1, traderOrdinal: 1 })
    const second = run({ inventory: pair }, { ...TRADE, ordinal: 2 })

    expect(first.events[0]).toEqual({ type: 'inventory:removed', ids: [GINSENG_ID] })
    expect(second.events[0]).toEqual({ type: 'inventory:removed', ids: [FANG_ID] })
    expect(second.registry.get(ACTOR_ID)?.inventory).toContain(pair[0])
  })

  it('서수 99는 아흔아홉째 아이템과 아흔아홉째 몬스터를 고른다', () => {
    const inventory = Array.from({ length: 99 }, (_, i) => ginseng({ _id: `ginseng-${i + 1}` }))
    const creatures = Array.from({ length: 99 }, (_, i) =>
      trader({ instanceId: `mon-${i + 1}`, flags: i === 98 ? trader().flags : NO_FLAGS }),
    )
    const h = run({ inventory, creatures }, { ...TRADE, ordinal: 99, traderOrdinal: 99 })

    expect(h.events[0]).toEqual({ type: 'inventory:removed', ids: ['ginseng-99'] })
  })

  it('PDINVI면 MINVIS 몬스터와 OINVIS 아이템으로 교환한다', () => {
    const h = run({
      character: DETECT,
      creatures: [trader({ flags: flagsHex(MINVIS, MTRADE) })],
      inventory: [ginseng({ flags: flagsHex(OINVIS) })],
    })

    expect(h.events.at(-1)).toMatchObject({ type: 'item:traded', rewardName: '비약' })
  })

  it('내용물 있는 컨테이너를 내놓으면 툼스톤은 최상위 _id 한 건이다', () => {
    const { _id, owner, slot, equipped, schemaVersion, objnum, ...props } = fang()
    void [_id, owner, slot, equipped, schemaVersion, objnum]
    const h = run({ inventory: [ginseng({ contains: [{ ...props, contains: [] }] })] })

    expect(h.events[0]).toEqual({ type: 'inventory:removed', ids: [GINSENG_ID] })
    expect(h.markObjectDeleted.mock.calls).toEqual([[GINSENG_ID]])
    expect(h.registry.get(ACTOR_ID)?.inventory).toHaveLength(1)
  })

  it('같은 몬스터와 거듭 교환할 수 있다', () => {
    const h = setupTrade({ inventory: [ginseng(), ginseng({ _id: FANG_ID })] })

    expect(h.fire().at(-1)).toMatchObject({ rewardName: '비약' })
    expect(h.fire().at(-1)).toMatchObject({ rewardName: '비약' })
    expect(h.registry.get(ACTOR_ID)?.inventory.map((o) => o.name)).toEqual(['비약', '비약'])
    expect(TEMPLATES.get(GINSENG)?.name).toBe('산삼')
  })
})

describe('createTradeHandler — 관찰자', () => {
  it('본인을 뺀 관찰자가 내놓은 아이템 이름을 받고 방 스냅샷은 보내지 않는다', () => {
    const h = run()

    expect(receivedBy(h.sendToRoom, OBSERVER_ID)).toEqual([OBSERVED])
    expect(receivedBy(h.sendToRoom, SEER_ID)).toEqual([OBSERVED])
    expect(receivedBy(h.sendToRoom, ACTOR_ID)).toEqual([])
    expect(h.sendToRoom).toHaveBeenCalledTimes(1)
  })

  it('통지는 소지품 교체와 마킹이 끝난 뒤에 보낸다', () => {
    const h = setupTrade()
    let callsAtSend: readonly string[] = []
    h.sendToRoom.mockImplementation(() => {
      callsAtSend = [...h.calls]
    })

    h.fire()

    expect(callsAtSend).toEqual([
      `register:${ACTOR_ID}`,
      `objectDirty:${NEW_OBJECT_ID}`,
      `objectDeleted:${GINSENG_ID}`,
    ])
  })

  it('투명 행위자를 못 보는 관찰자는 건너뛰고 감지 관찰자는 받는다', () => {
    const h = run({ actorFlags: { [ACTOR_ID]: flagsHex(PINVIS), [SEER_ID]: flagsHex(PDINVI) } })

    expect(receivedBy(h.sendToRoom, OBSERVER_ID)).toEqual([])
    expect(receivedBy(h.sendToRoom, SEER_ID)).toEqual([OBSERVED])
  })

  it('전송이 던져도 본인 응답과 상태는 그대로 반영된다', () => {
    const h = setupTrade()
    h.sendToRoom.mockImplementation(() => {
      throw new Error('boom')
    })

    expect(h.fire().map((e) => e.type)).toEqual([
      'inventory:removed',
      'inventory:added',
      'item:traded',
    ])
    expect(h.registry.get(ACTOR_ID)?.inventory.map((o) => o._id)).toEqual([NEW_OBJECT_ID])
    expect(h.logError).toHaveBeenCalledTimes(1)
  })

  it.each([undefined, ''])('행위자 이름이 %j이면 관찰 통지를 생략한다', (name) => {
    const h = setupTrade()

    const events = h.fire(TRADE, { resolveCharacterName: () => name })

    expect(events).toHaveLength(3)
    expect(h.sendToRoom).not.toHaveBeenCalled()
  })
})
