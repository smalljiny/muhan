import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { ClientCommand, ContainedObject, ObjectInstance } from 'shared'
import { composeCharacterFlags } from '../../character/flags.js'
import { GIVE_TEXT, judgeGiveObject } from '../../items/give.js'
import { ONEWEV } from '../../items/flags.js'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { PDINVI, PINVIS } from '../../world/hexFlags.js'
import { flagsHex } from '../../world/roomFixtures.testutil.js'
import { toInventoryItemView } from '../inventoryView.js'
import { normalizeHandlerEvents } from '../router.js'
import { createGiveHandler } from './give.js'
import {
  CREATURE_NAME,
  GIVER_NAME,
  RECIPIENT_ID,
  RECIPIENT_NAME,
  sentTo,
  setupGive,
  type GiveSetupOptions,
} from './give.testutil.js'
import { ACTOR, ACTOR_ID, NOW, OBSERVER_ID, SEER_ID, receivedBy } from './itemHandler.testutil.js'

/**
 * item:give 핸들러 — 스펙 §3.3 단계 0~11. 판정 게이트 순서 자체는 `items/give.test.ts`가 고정한다.
 */

vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

vi.mock('../../items/give.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../items/give.js')>()
  return { ...actual, judgeGiveObject: vi.fn(actual.judgeGiveObject) }
})

const SWORD_ID = '650000000000000000000aaa'
const HIDDEN = { hidden: { until: NOW + 1000 } }

function sword(overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({ _id: SWORD_ID, name: '장검', keys: ['검'], ...overrides })
}

function content(overrides: Partial<ContainedObject> = {}): ContainedObject {
  const { _id, owner, slot, equipped, schemaVersion, objnum, ...props } = sword()
  void [_id, owner, slot, equipped, schemaVersion, objnum]
  return { ...props, name: '사과', ...overrides }
}

function owned(id: string, name: string): ObjectInstance {
  return makeObjectInstance({ _id: id, name, owner: { type: 'character', id: RECIPIENT_ID } })
}

const GIVE: ClientCommand = {
  type: 'item:give',
  target: '장검',
  recipient: RECIPIENT_NAME,
  id: 'g1',
}

function run(command: ClientCommand = GIVE, options: GiveSetupOptions = {}) {
  const h = setupGive({ inventory: [sword()], ...options })
  const events = normalizeHandlerEvents(createGiveHandler(h.deps)(command, ACTOR))
  return { ...h, events }
}

function rejected(message: string, correlationId = 'g1') {
  return [{ type: 'error', code: 'rule_rejected', message, correlationId }]
}

/** 거부 경로의 부작용 0 — register·objects 마킹·개별 전송·방 전송 모두 없음(은신 해제 제외). */
function expectNoSideEffects(h: ReturnType<typeof run>): void {
  expect(h.register).not.toHaveBeenCalled()
  expect(h.markObjectDirty).not.toHaveBeenCalled()
  expect(h.marks).toEqual([])
  expect(h.sendToCharacter).not.toHaveBeenCalled()
  expect(h.sendToRoom).not.toHaveBeenCalled()
}

beforeEach(() => {
  vi.mocked(composeCharacterFlags).mockClear()
  vi.mocked(judgeGiveObject).mockClear()
})

describe('createGiveHandler — 성공', () => {
  it('본인에게 [inventory:removed, item:given]을 돌려준다', () => {
    const { events } = run()

    expect(events).toEqual([
      { type: 'inventory:removed', ids: [SWORD_ID] },
      {
        type: 'item:given',
        recipientName: RECIPIENT_NAME,
        recipientKind: 'player',
        itemName: '장검',
        amount: null,
      },
    ])
  })

  it('받는 사람은 inventory:added{item, index} → item:received를 받고 index는 정렬 위치다', () => {
    const recipientInventory = [
      owned('650000000000000000000b01', '가죽'),
      owned('650000000000000000000b02', '활'),
    ]
    const h = run(GIVE, { recipientInventory })

    const doc = { ...sword(), owner: { type: 'character' as const, id: RECIPIENT_ID } }
    expect(sentTo(h.sendToCharacter, RECIPIENT_ID)).toEqual([
      { type: 'inventory:added', item: toInventoryItemView(doc), index: 1 },
      { type: 'item:received', giverName: GIVER_NAME, itemName: '장검', amount: null },
    ])
    expect(h.registry.get(RECIPIENT_ID)?.inventory.map((o) => o.name)).toEqual([
      '가죽',
      '장검',
      '활',
    ])
    expect(h.sendToCharacter.mock.calls.every(([id]) => id === RECIPIENT_ID)).toBe(true)
  })

  it('주는 사람 소지품에서 빼고 받는 사람 소지품에 owner를 바꾼 문서를 넣는다', () => {
    const h = run()

    expect(h.registry.get(ACTOR_ID)?.inventory).toEqual([])
    expect(h.registry.get(RECIPIENT_ID)?.inventory).toEqual([
      { ...sword(), owner: { type: 'character', id: RECIPIENT_ID } },
    ])
  })

  it('owner 교체 문서를 markObjectDirty로 1회 마킹하고 캐릭터·툼스톤 마킹은 없다', () => {
    const h = run()

    expect(h.markObjectDirty).toHaveBeenCalledTimes(1)
    expect(h.markObjectDirty).toHaveBeenCalledWith({
      ...sword(),
      owner: { type: 'character', id: RECIPIENT_ID },
    })
    expect(h.marks).toEqual([['objectDirty', SWORD_ID]])
  })

  it('관찰자는 item:giveObserved를 받고 두 당사자는 받지 않는다', () => {
    const h = run()

    expect(receivedBy(h.sendToRoom, OBSERVER_ID)).toEqual([
      {
        type: 'item:giveObserved',
        giverName: GIVER_NAME,
        recipientName: RECIPIENT_NAME,
        recipientKind: 'player',
        itemName: '장검',
        amount: null,
      },
    ])
    expect(receivedBy(h.sendToRoom, ACTOR_ID)).toEqual([])
    expect(receivedBy(h.sendToRoom, RECIPIENT_ID)).toEqual([])
  })

  it('서수로 물건과 받는 사람을 고른다', () => {
    const second = sword({ _id: '650000000000000000000aab', adjustment: 1 })
    const h = run(
      { type: 'item:give', target: '장검', ordinal: 2, recipient: '철', recipientOrdinal: 1 },
      { inventory: [sword(), second] },
    )

    expect(h.events[0]).toEqual({ type: 'inventory:removed', ids: [second._id] })
    expect(h.resolveRoomPlayer).toHaveBeenCalledWith(
      h.room,
      '철',
      { characterId: ACTOR_ID, flags: expect.any(String) as string },
      1,
    )
  })

  it('받는 사람 소지 상태는 받는 사람 라이브 엔트리와 받는 사람 flags로 판정한다', () => {
    const recipientFlags = flagsHex(PDINVI)
    const h = run(GIVE, { actorFlags: { [RECIPIENT_ID]: recipientFlags } })

    expect(judgeGiveObject).toHaveBeenCalledTimes(1)
    expect(vi.mocked(judgeGiveObject).mock.calls[0]?.[0].recipientCarrier).toEqual({
      live: expect.objectContaining({
        character: expect.objectContaining({ _id: RECIPIENT_ID }) as unknown,
      }) as unknown,
      flags: recipientFlags,
    })
    expect(h.events[0]?.type).toBe('inventory:removed')
  })

  it('명령 하나에 composeCharacterFlags를 1회만 부른다', () => {
    run()

    expect(composeCharacterFlags).toHaveBeenCalledTimes(1)
  })
})

describe('createGiveHandler — 투명 당사자', () => {
  it('투명한 주는 사람을 받는 사람이 못 보면 giverName이 null이다', () => {
    const h = run(GIVE, { actorFlags: { [ACTOR_ID]: flagsHex(PINVIS) } })

    expect(sentTo(h.sendToCharacter, RECIPIENT_ID).at(-1)).toEqual({
      type: 'item:received',
      giverName: null,
      itemName: '장검',
      amount: null,
    })
  })

  it('투명한 주는 사람을 못 보는 관찰자는 건너뛰고 감지 관찰자는 받는다', () => {
    const h = run(GIVE, {
      actorFlags: { [ACTOR_ID]: flagsHex(PINVIS), [SEER_ID]: flagsHex(PDINVI) },
    })

    expect(receivedBy(h.sendToRoom, OBSERVER_ID)).toEqual([])
    expect(receivedBy(h.sendToRoom, SEER_ID).map((e) => e.type)).toEqual(['item:giveObserved'])
  })

  it('투명한 받는 사람을 못 보는 관찰자도 건너뛴다', () => {
    const h = run(GIVE, {
      actorFlags: { [RECIPIENT_ID]: flagsHex(PINVIS), [SEER_ID]: flagsHex(PDINVI) },
      resolveRoomPlayer: () => RECIPIENT_ID,
    })

    expect(receivedBy(h.sendToRoom, OBSERVER_ID)).toEqual([])
    expect(receivedBy(h.sendToRoom, SEER_ID).map((e) => e.type)).toEqual(['item:giveObserved'])
  })
})

describe('createGiveHandler — 은신 해제 시점(D6)', () => {
  it('물건이 없으면 은신을 유지한다', () => {
    const h = run({ ...GIVE, target: '방패' }, { character: HIDDEN })

    expect(h.events).toEqual(rejected(GIVE_TEXT.notCarried))
    expect(h.deps.releaseStealth).not.toHaveBeenCalled()
    expect(h.registry.get(ACTOR_ID)?.character.hidden).toEqual(HIDDEN.hidden)
    expectNoSideEffects(h)
  })

  it('물건은 있고 받는 사람이 없으면 은신을 풀고 거부한다', () => {
    const h = run({ ...GIVE, recipient: '영희' }, { character: HIDDEN })

    expect(h.events).toEqual(rejected(GIVE_TEXT.noSuchPerson))
    expect(h.deps.releaseStealth).toHaveBeenCalledWith(ACTOR_ID)
    expect(h.registry.get(ACTOR_ID)?.character.hidden).toBeNull()
    expectNoSideEffects(h)
  })

  it('자기 자신이면 은신을 푼 뒤 자기 자신 문구로 거부한다', () => {
    const h = run({ ...GIVE, recipient: GIVER_NAME }, { character: HIDDEN })

    expect(h.events).toEqual(rejected(GIVE_TEXT.self))
    expect(h.registry.get(ACTOR_ID)?.character.hidden).toBeNull()
    expect(h.registry.get(ACTOR_ID)?.inventory).toHaveLength(1)
    expectNoSideEffects(h)
  })

  it('소지 한도로 거부돼도 은신은 풀린 채다', () => {
    const h = run(GIVE, { character: HIDDEN, inventory: [sword({ weight: 1_000_000 })] })

    expect(h.events).toEqual(rejected(GIVE_TEXT.cannotCarry(RECIPIENT_NAME)))
    expect(h.registry.get(ACTOR_ID)?.character.hidden).toBeNull()
    expectNoSideEffects(h)
  })
})

describe('createGiveHandler — 거부', () => {
  it('임무 물건은 임무 문구로 거부하고 부작용이 없다', () => {
    const h = run(GIVE, { inventory: [sword({ questnum: 3 })] })

    expect(h.events).toEqual(rejected(GIVE_TEXT.quest))
    expectNoSideEffects(h)
  })

  it.each([
    ['이벤트 물건', sword({ flags: flagsHex(ONEWEV) }), GIVE_TEXT.event],
    ['임무 내용물', sword({ contains: [content({ questnum: 1 })] }), GIVE_TEXT.contentsQuest],
    [
      '이벤트 내용물',
      sword({ contains: [content({ flags: flagsHex(ONEWEV) })] }),
      GIVE_TEXT.contentsEvent,
    ],
  ])('%s는 원문으로 거부하고 부작용이 없다', (_label, object, message) => {
    const h = run(GIVE, { inventory: [object] })

    expect(h.events).toEqual(rejected(message))
    expectNoSideEffects(h)
  })

  it('같은 방 몬스터 이름을 지목해도 "그런 사람은 여기 없어요!"이고 몬스터를 찾지 않는다', () => {
    const h = run({ ...GIVE, recipient: CREATURE_NAME })

    expect(h.events).toEqual(rejected(GIVE_TEXT.noSuchPerson))
    expect(h.resolveRoomCreature).not.toHaveBeenCalled()
    expectNoSideEffects(h)
  })

  it('id가 없으면 correlationId 없이 거부한다', () => {
    const h = run({ type: 'item:give', target: '방패', recipient: RECIPIENT_NAME })

    expect(h.events).toEqual([
      { type: 'error', code: 'rule_rejected', message: GIVE_TEXT.notCarried },
    ])
  })
})

describe('createGiveHandler — 조립 오류', () => {
  it('owner 교체 문서가 objectSchema를 통과하지 못하면 error{internal}이고 아무것도 바꾸지 않는다', () => {
    const h = run(GIVE, { inventory: [sword({ value: 1.5 })] })

    expect(h.events).toMatchObject([{ type: 'error', code: 'internal', correlationId: 'g1' }])
    expectNoSideEffects(h)
    expect(h.registry.get(ACTOR_ID)?.inventory).toHaveLength(1)
    expect(h.deps.logger.error).toHaveBeenCalled()
  })

  it('받는 사람 라이브 엔트리가 없으면 error{internal}이다', () => {
    const h = run(GIVE, { resolveRoomPlayer: () => 'ghost' })

    expect(h.events).toMatchObject([{ type: 'error', code: 'internal', correlationId: 'g1' }])
    expectNoSideEffects(h)
  })

  it('행위자가 라이브에 없으면 error{internal}이다', () => {
    const h = run(GIVE, { registered: false })

    expect(h.events).toMatchObject([{ type: 'error', code: 'internal' }])
    expectNoSideEffects(h)
  })

  it('다른 명령이면 undefined를 돌려준다', () => {
    const h = setupGive()

    expect(createGiveHandler(h.deps)({ type: 'item:drop', target: '장검' }, ACTOR)).toBeUndefined()
  })
})
