import { describe, it, expect, vi } from 'vitest'
import { SPELL_NO, type ExitEdge, type ObjectInstance, type ServerEvent } from 'shared'
import { grantBlind } from '../../combat/statusEffects.js'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import {
  ARMOR,
  BLUNT,
  BODY,
  HELD,
  KEY,
  LIGHTSOURCE,
  MISC,
  MISSILE,
  POLE,
  SHARP,
  THRUST,
  WIELD,
} from '../../items/taxonomy.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { hasFlag, XCLOSD, XCLOSS, XLOCKD, XLOCKS } from '../../world/door.js'
import { exitFlags, makeExit, makeRoom } from '../../world/roomFixtures.testutil.js'
import { knownSpells } from '../castFixtures.testutil.js'
import { toInventoryItemView } from '../inventoryView.js'
import { makeToughCreature, NOW, receivedBy } from './attack.testutil.js'
import { observer } from './castHandler.testutil.js'
import { createUseHandler, type ItemCommandHandler } from './itemUse.js'
import { createDrinkHandler } from './itemUseDrink.js'
import {
  actor,
  drinker,
  eventsOf,
  liveOf,
  makePotion,
  makeScroll,
  makeWand,
  runUse as run,
  setupItemUse,
  typesOf,
  useCommand,
  type ItemUseHarness,
  type ItemUseSetupOptions,
} from './itemUse.testutil.js'

/**
 * item:use — 원본 `use()`(command9.c:482-552). 소지품(미착용)만 탐색하고, 은신을 푼 뒤 타입별로 무장·착용·쥐기·
 * 마셔·읽어·zap 핸들러에 위임한다(스펙 §3.2 끝 단락, G5). 위임 결과는 같은 지목을 위임 대상 핸들러에 직접 준
 * 결과와 같아야 한다.
 */

// 시전 하네스가 `composeCharacterFlags` 계수를 비우므로 부분 mock이 있어야 한다(itemUse.testutil 머리말).
vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

// 마셔 핸들러는 `createUseHandler`가 안에서 만든다. 기본은 실제 구현이고, 빈 응답 테스트만 한 번 바꿔 끼운다.
vi.mock('./itemUseDrink.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./itemUseDrink.js')>()
  return { ...actual, createDrinkHandler: vi.fn(actual.createDrinkHandler) }
})

const HIDDEN_UNTIL = 10_000
const hidden = { hidden: { until: HIDDEN_UNTIL } }

/** :494·:507 — 인자 없음과 소지품에 없음이 같은 문구다. */
const NO_ARGUMENT = '무엇을 사용하시려구요?'
/** :549 — print 인자의 끝 `\n`만 뺐다. */
const UNUSABLE = '그것을 어떻게 사용하시려구요?'

/** 거부 단정 — 원본 문구 하나(상관 키 반향), 마킹·rng 없음. */
function expectRejected(h: ItemUseHarness, events: readonly ServerEvent[], message: string) {
  expect(events).toEqual([{ type: 'error', code: 'rule_rejected', message, correlationId: 'u1' }])
  expect(h.marks).toEqual([])
  expect(h.rngSpy).not.toHaveBeenCalled()
}

/** 무기 — 시드 캐릭터(FIGHTER·레벨 7)로 무장 게이트를 모두 통과한다. */
function weapon(type: number, overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({
    _id: 'weapon-1',
    name: '장검',
    keys: ['장검'],
    type,
    wearflag: WIELD,
    ndice: 1,
    sdice: 4,
    pdice: 0,
    ...overrides,
  })
}

function armor(): ObjectInstance {
  return makeObjectInstance({
    _id: 'armor-1',
    name: '갑옷',
    keys: ['갑옷'],
    type: ARMOR,
    wearflag: BODY,
    armor: 3,
    shotsmax: 10,
    shotscur: 10,
  })
}

function torch(): ObjectInstance {
  return makeObjectInstance({
    _id: 'torch-1',
    name: '횃불',
    keys: ['횃불'],
    type: LIGHTSOURCE,
    wearflag: HELD,
    ndice: 1,
    sdice: 4,
  })
}

/** 위임 대상 핸들러에 같은 지목을 직접 준 결과 — 새 하네스(같은 설정)에서 실행한다. */
type DirectRun = (h: ItemUseHarness, objectId: string) => readonly ServerEvent[]

const direct = {
  wield: (h, objectId) => eventsOf(h.wield({ type: 'item:wield', objectId, id: 'u1' }, actor)),
  wear: (h, objectId) => eventsOf(h.wear({ type: 'item:wear', objectId, id: 'u1' }, actor)),
  hold: (h, objectId) => eventsOf(h.hold({ type: 'item:hold', objectId, id: 'u1' }, actor)),
  drink: (h, objectId) => eventsOf(h.drink({ type: 'item:drink', objectId, id: 'u1' }, actor)),
} satisfies Record<string, DirectRun>

describe('item:use — 탐색(command9.c:493-514)', () => {
  it('지목이 없으면 "무엇을 사용하시려구요?"(:494)이고 은신을 풀지 않는다', () => {
    const h = setupItemUse({ inventory: [makePotion()], character: hidden })

    expectRejected(h, run(h, { type: 'item:use', id: 'u1' }), NO_ARGUMENT)
    expect(h.releaseStealth).not.toHaveBeenCalled()
  })

  it('소지품에 없으면 "무엇을 사용하시려구요?"(:507)이고 은신을 풀지 않는다(바닥 OUSEFL은 범위 밖)', () => {
    const h = setupItemUse({ inventory: [makePotion()], character: hidden })

    expectRejected(h, run(h, useCommand({ target: '칼' })), NO_ARGUMENT)
    expect(h.releaseStealth).not.toHaveBeenCalled()
    expect(liveOf(h).character.hidden).toEqual({ until: HIDDEN_UNTIL })
  })

  it.each([
    ['이름', { target: '회복약' }],
    ['id', { objectId: 'pot-1' }],
  ])(
    '착용 중인 물약만 있으면 %s 지목이어도 찾지 못해 거부한다(소지품만 탐색, 마셔와 다르다)',
    (_l, fields) => {
      const worn = makePotion({ equipped: true, slot: HELD - 1 })
      const h = setupItemUse({ inventory: [worn], character: hidden })

      expectRejected(h, run(h, useCommand(fields)), NO_ARGUMENT)
      expect(liveOf(h).inventory).toEqual([worn])
      expect(h.releaseStealth).not.toHaveBeenCalled()
    },
  )

  it('라이브 엔트리가 없으면 error{internal}이다', () => {
    const h = setupItemUse({ inventory: [makePotion()] })

    const events = eventsOf(h.use(useCommand(), { ...actor, characterId: 'nobody' }))

    expect(events).toEqual([expect.objectContaining({ type: 'error', code: 'internal' })])
  })

  it('item:use가 아닌 명령은 처리하지 않는다', () => {
    const h = setupItemUse()

    expect(h.use({ type: 'item:drink', objectId: 'pot-1' }, actor)).toBeUndefined()
  })
})

describe('item:use — 타입별 위임 표(:522-550)', () => {
  it.each([
    ['SHARP', SHARP],
    ['THRUST', THRUST],
    ['BLUNT', BLUNT],
    ['POLE', POLE],
    ['MISSILE', MISSILE],
  ])('%s 무기는 무장(item:wield)에 위임한다(:524-529)', (_label, type) => {
    const options = { inventory: [weapon(type)] }

    const events = run(setupItemUse(options), useCommand({ target: '장검' }))

    expect(events).toEqual(direct.wield(setupItemUse(options), 'weapon-1'))
    expect(events.at(-1)).toMatchObject({ type: 'item:equipped', action: 'wield' })
  })

  it('갑옷은 착용(item:wear)에 위임한다(:530-531)', () => {
    const options = { inventory: [armor()] }

    const events = run(setupItemUse(options), useCommand({ target: '갑옷' }))

    expect(events).toEqual(direct.wear(setupItemUse(options), 'armor-1'))
    expect(events.at(-1)).toMatchObject({ type: 'item:equipped', action: 'wear', wearflag: BODY })
  })

  it('광원은 쥐기(item:hold)에 위임한다(:546-547)', () => {
    const options = { inventory: [torch()] }

    const events = run(setupItemUse(options), useCommand({ objectId: 'torch-1' }))

    expect(events).toEqual(direct.hold(setupItemUse(options), 'torch-1'))
    expect(events.at(-1)).toMatchObject({ type: 'item:equipped', action: 'hold' })
  })

  it('물약은 마셔(item:drink)에 위임한다(:532-533)', () => {
    const options = { inventory: [makePotion()], character: { hpCurrent: 10 } }

    const events = run(setupItemUse(options), useCommand({ target: '회복약' }))

    expect(events).toEqual(direct.drink(setupItemUse(options), 'pot-1'))
    expect(typesOf(events)).toEqual([
      'magic:cast',
      'character:stats',
      'item:consumed',
      'inventory:updated',
    ])
    expect(events[0]).toMatchObject({ outcome: 'restored', delivery: 'potion' })
  })

  it('물약에 실린 주문 대상은 버리고 자기 자신에게 마신다(Story 7 이월 — 원본은 "자신에게만" 거부)', () => {
    const options: ItemUseSetupOptions = {
      inventory: [makePotion()],
      character: { hpCurrent: 10 },
      creatures: [makeToughCreature()],
    }

    const events = run(
      setupItemUse(options),
      useCommand({ objectId: 'pot-1', castTarget: '고블린' }),
    )

    expect(events).toEqual(direct.drink(setupItemUse(options), 'pot-1'))
    expect(events[0]).toMatchObject({ target: { kind: 'self' }, delivery: 'potion' })
  })

  it('두루마리는 읽어(item:read)에 주문 대상과 함께 위임한다(:534-535)', () => {
    const options: ItemUseSetupOptions = {
      inventory: [makeScroll()],
      creatures: [makeToughCreature()],
    }
    const fields = { castTarget: '고블린' }

    const events = run(setupItemUse(options), useCommand({ target: '상처비서', ...fields }))

    const h = setupItemUse(options)
    expect(events).toEqual(
      eventsOf(h.read({ type: 'item:read', objectId: 'scr-1', id: 'u1', ...fields }, actor)),
    )
    expect(events).toContainEqual(
      expect.objectContaining({ type: 'magic:cast', outcome: 'hit', delivery: 'scroll' }),
    )
  })

  it('막대는 zap(item:zap)에 주문 대상과 함께 위임한다(:536-543)', () => {
    const options: ItemUseSetupOptions = {
      inventory: [makeWand()],
      creatures: [makeToughCreature()],
    }
    const fields = { castTarget: '고블린', castOrdinal: 1 }

    const events = run(setupItemUse(options), useCommand({ target: '삭풍막대', ...fields }))

    const h = setupItemUse(options)
    expect(events).toEqual(
      eventsOf(h.zap({ type: 'item:zap', objectId: 'wand-1', id: 'u1', ...fields }, actor)),
    )
    expect(events).toContainEqual(
      expect.objectContaining({ type: 'magic:cast', outcome: 'hit', delivery: 'wand' }),
    )
  })

  it.each([['기타', MISC]])(
    '%s는 "그것을 어떻게 사용하시려구요?"로 거부하되 은신은 풀린다(:544-549, 해제가 switch 앞)',
    (_l, type) => {
      const h = setupItemUse({
        inventory: [makeObjectInstance({ _id: 'misc-1', name: '열쇠', keys: ['열쇠'], type })],
        character: hidden,
      })

      const events = run(h, useCommand({ target: '열쇠' }))

      expect(events).toEqual([
        { type: 'error', code: 'rule_rejected', message: UNUSABLE, correlationId: 'u1' },
      ])
      expect(h.rngSpy).not.toHaveBeenCalled()
      expect(liveOf(h).character.hidden).toBeNull()
    },
  )
})

/**
 * 열쇠(:544-545) — 오라클 `use`는 `cmnd`를 그대로 `unlock`에 넘긴다(스펙 §3.6, D7). as-shipped 특이 동작: 첫 인자
 * (열쇠 이름)가 출구 이름으로, 둘째 인자(주문 대상 `castTarget`)가 열쇠 이름으로 해석된다. 판정·문구는 풀어
 * 판정 표(`doorGates.ts`)의 것이다.
 */
describe('item:use — 열쇠는 같은 인자로 풀기에 위임(:544-545, as-shipped)', () => {
  const KEY_NO = 7
  const UNLOCK_WHAT = '무엇을 풀고 싶으세요?'
  const UNLOCK_NO_KEY_ARG = '뭘 가지고 열려구요?'

  /** 출구 — 닫고 잠글 수 있고(XCLOSS·XLOCKS) 닫히고 잠긴(XCLOSD·XLOCKD) 상태, 열쇠 번호 7. */
  function lockedExit(name: string): ExitEdge {
    return {
      ...makeExit(name, exitFlags(XCLOSS, XLOCKS, XCLOSD, XLOCKD)),
      key: KEY_NO,
      ltime: 5,
    }
  }

  /** 열쇠 소지품 — 번호 7, 충전 2. */
  function doorKey(overrides: Partial<ObjectInstance> = {}): ObjectInstance {
    return makeObjectInstance({
      _id: 'key-1',
      name: '문 열쇠',
      type: KEY,
      ndice: KEY_NO,
      shotsmax: 3,
      shotscur: 2,
      use_output: '',
      ...overrides,
    })
  }

  /** 풀기 거부 단정 — 원문 하나, 은신 해제(:516)의 캐릭터 마킹 외 마킹·rng 없음. */
  function expectUnlockRejected(
    h: ItemUseHarness,
    events: readonly ServerEvent[],
    message: string,
  ) {
    expect(events).toEqual([{ type: 'error', code: 'rule_rejected', message, correlationId: 'u1' }])
    expect(h.marks.filter(([kind]) => kind !== 'character')).toEqual([])
    expect(h.rngSpy).not.toHaveBeenCalled()
    expect(liveOf(h).character.hidden).toBeNull()
  }

  function setupKey(exit: ExitEdge | undefined, key = doorKey()): ItemUseHarness {
    const h = setupItemUse({ inventory: [key], character: hidden })
    if (exit !== undefined) h.room.exits.push(exit)
    return h
  }

  it('열쇠 이름과 맞는 출구가 없으면 "무엇을 풀고 싶으세요?"로 거부되고 은신은 풀린다', () => {
    const h = setupKey(lockedExit('북쪽'))

    const events = run(h, useCommand({ target: '문', castTarget: '문' }))

    expectUnlockRejected(h, events, UNLOCK_WHAT)
  })

  it('열쇠 이름이 잠긴 출구 이름의 접두이고 둘째 인자가 없으면 "뭘 가지고 열려구요?"다', () => {
    const exit = lockedExit('문짝')
    const h = setupKey(exit)

    const events = run(h, useCommand({ target: '문' }))

    expectUnlockRejected(h, events, UNLOCK_NO_KEY_ARG)
    expect(hasFlag(exit.flags, XLOCKD)).toBe(true)
  })

  it('target과 castTarget이 출구·열쇠를 가리키면 문이 풀리고 열쇠가 1 소모된다', () => {
    const exit = lockedExit('문')
    const h = setupKey(exit)

    const events = run(h, useCommand({ target: '문', castTarget: '문' }))

    const spent = doorKey({ shotscur: 1 })
    expect(events).toEqual([
      { type: 'world:doorResult', action: 'unlock', exit: '문', succeeded: true },
      { type: 'inventory:updated', items: [toInventoryItemView(spent)] },
    ])
    expect(hasFlag(exit.flags, XLOCKD)).toBe(false)
    expect(exit.ltime).toBe(NOW)
    expect(liveOf(h).inventory).toEqual([spent])
    expect(h.markObjectDirty).toHaveBeenCalledTimes(1)
    // :516 해제 뒤 풀기의 해제(command6.c:530)는 무동작이다 — revealed 방송은 1회다.
    expect(h.broadcastVisibility).toHaveBeenCalledTimes(1)
  })

  it('target 서수는 출구 서수로, castOrdinal은 열쇠 서수로 넘긴다', () => {
    const first = lockedExit('문')
    const second = lockedExit('문')
    const other = doorKey({ _id: 'key-0', ndice: KEY_NO + 1 })
    const key = doorKey()
    const h = setupItemUse({ inventory: [other, key], character: hidden })
    h.room.exits.push(first, second)

    // 첫 인자 '문' 서수 2 — 소지품에서도 둘째 열쇠(key-1)를 찾고, 출구도 둘째 '문'을 가리킨다.
    const events = run(
      h,
      useCommand({ target: '문', ordinal: 2, castTarget: '문', castOrdinal: 2 }),
    )

    expect(events[0]).toEqual({
      type: 'world:doorResult',
      action: 'unlock',
      exit: '문',
      succeeded: true,
    })
    expect(hasFlag(first.flags, XLOCKD)).toBe(true)
    expect(hasFlag(second.flags, XLOCKD)).toBe(false)
  })

  it('objectId로 지목하면 열쇠 이름을 출구 이름으로 넘기고 열쇠 인자는 없다', () => {
    const exit = lockedExit('문 열쇠')
    const h = setupKey(exit)

    const events = run(h, useCommand({ objectId: 'key-1' }))

    expectUnlockRejected(h, events, UNLOCK_NO_KEY_ARG)
  })

  it('objectId 지목이면 castTarget이 있어도 열쇠 인자로 넘기지 않는다', () => {
    const exit = lockedExit('문 열쇠')
    const h = setupKey(exit)

    const events = run(h, useCommand({ objectId: 'key-1', castTarget: '문' }))

    expectUnlockRejected(h, events, UNLOCK_NO_KEY_ARG)
    expect(hasFlag(exit.flags, XLOCKD)).toBe(true)
  })

  it('objectId 지목의 출구 서수는 1이다 — 같은 이름 출구가 둘이면 첫째를 판정한다', () => {
    const unlocked = { ...lockedExit('문 열쇠'), flags: exitFlags(XCLOSS, XLOCKS) }
    const h = setupKey(unlocked)
    h.room.exits.push(lockedExit('문 열쇠'))

    const events = run(h, useCommand({ objectId: 'key-1' }))

    expectUnlockRejected(h, events, '그것은 잠궈져 있지 않습니다.')
  })

  it.each([
    ['instanceId', { instanceId: 'mob-1' }],
    ['characterId', { characterId: 'char-9' }],
  ])('instanceId·characterId는 열쇠 인자로 넘기지 않는다 — %s', (_l, fields) => {
    const h = setupKey(lockedExit('문'))

    const events = run(h, useCommand({ target: '문', ...fields }))

    expectUnlockRejected(h, events, UNLOCK_NO_KEY_ARG)
  })
})

describe('item:use — 사용 모두(:497-498)', () => {
  it('모두 착용(item:wear{all})에 위임한다', () => {
    const options = { inventory: [armor(), torch()] }

    const events = run(setupItemUse(options), { type: 'item:use', all: true, id: 'u1' })

    const h = setupItemUse(options)
    expect(events).toEqual(eventsOf(h.wear({ type: 'item:wear', all: true, id: 'u1' }, actor)))
    expect(events.at(-1)).toMatchObject({ type: 'item:equipped', action: 'wear', wearflag: null })
  })

  it('은신 중이면 모두 착용 위임이 은신을 푼다(착용 핸들러 command3.c:38) — 해제 방송은 1회다', () => {
    const h = setupItemUse({ inventory: [armor(), torch()], character: hidden })

    run(h, { type: 'item:use', all: true, id: 'u1' })

    expect(liveOf(h).character.hidden).toBeNull()
    expect(h.broadcastVisibility).toHaveBeenCalledTimes(1)
  })
})

describe('item:use — 은신 해제(:516)와 소비', () => {
  it('은신 해제가 위임보다 먼저다 — revealed 방송이 무장 관찰자 통지보다 앞선다', () => {
    const h = setupItemUse({
      inventory: [weapon(SHARP)],
      character: hidden,
      others: [observer()],
    })

    run(h, useCommand({ objectId: 'weapon-1' }))

    const observedOrder = h.sendToCharacter.mock.calls.findIndex(
      ([, event]) => event.type === 'item:observed',
    )
    expect(observedOrder).toBeGreaterThanOrEqual(0)
    expect(h.broadcastVisibility).toHaveBeenCalledTimes(1)
    const revealedAt = h.broadcastVisibility.mock.invocationCallOrder[0] ?? Infinity
    const observedAt = h.sendToCharacter.mock.invocationCallOrder[observedOrder] ?? -Infinity
    expect(revealedAt).toBeLessThan(observedAt)
    expect(liveOf(h).character.hidden).toBeNull()
  })

  it('위임 대상이 거부해도 은신은 풀린다 — 실명이면 읽어가 거부한다', () => {
    const h = setupItemUse({
      inventory: [makeScroll()],
      character: { ...grantBlind(drinker(), NOW + 10), ...hidden },
    })

    const events = run(h, useCommand({ objectId: 'scr-1' }))

    expect(events).toEqual([
      {
        type: 'error',
        code: 'rule_rejected',
        message: '당신은 그것을 읽을 수 있는 능력이 없습니다.',
        correlationId: 'u1',
      },
    ])
    expect(liveOf(h).character.hidden).toBeNull()
    expect(liveOf(h).inventory).toEqual([makeScroll()])
  })

  it('사용 목탁(비불제자)은 zap 사전 게이트로 거부되고 충전이 그대로다(D13 확장)', () => {
    const wand = makeWand({ name: '목탁', keys: ['목탁'], magicpower: SPELL_NO.SRVIGO + 1 })
    const h = setupItemUse({
      inventory: [wand],
      character: { spells: knownSpells(SPELL_NO.SRVIGO), ...hidden },
    })

    const events = run(h, useCommand({ target: '목탁' }))

    expect(events).toEqual([
      {
        type: 'error',
        code: 'rule_rejected',
        message: '이 주술은 불제자만이 사용할 수 있습니다.',
        correlationId: 'u1',
      },
    ])
    expect(liveOf(h).inventory).toEqual([wand])
    expect(h.marks.filter(([kind]) => kind !== 'character')).toEqual([])
    expect(h.combatRegistry.get(actor.characterId)).toBeUndefined()
  })

  it('찾은 그 인스턴스를 id로 넘긴다 — 같은 이름 두 번째 물약을 지목하면 두 번째가 소비된다', () => {
    const first = makePotion({ _id: 'pot-1' })
    const second = makePotion({ _id: 'pot-2', shotscur: 1 })
    const h = setupItemUse({ inventory: [first, second], character: { hpCurrent: 10 } })

    const events = run(h, useCommand({ target: '회복약', ordinal: 2 }))

    expect(events.at(-1)).toMatchObject({ type: 'inventory:removed' })
    expect(liveOf(h).inventory).toEqual([first])
  })
})

describe('item:use — 위임 대상의 빈 응답', () => {
  const EMPTY_RESPONSE_ERROR = {
    type: 'error',
    code: 'internal',
    message: '물건 사용을 처리할 수 없습니다',
    correlationId: 'u1',
  }

  /** 무장·착용·쥐기·마셔가 모두 빈 응답을 돌려주는 사용 핸들러. */
  function useWithEmptyDelegates(h: ItemUseHarness): ItemCommandHandler {
    const empty: ItemCommandHandler = () => undefined
    // 하네스를 만든 뒤에 한 번만 바꾼다. 바로 아래 호출이 소비하므로 다른 테스트로 새지 않는다.
    vi.mocked(createDrinkHandler).mockReturnValueOnce(empty)
    return createUseHandler(h.itemDeps, { wield: empty, wear: empty, hold: empty })
  }

  const cases = [
    ['무장', 'item:wield', useCommand({ objectId: 'weapon-1' })],
    ['착용', 'item:wear', useCommand({ objectId: 'armor-1' })],
    ['모두', 'item:wear', useCommand({ all: true })],
    ['쥐기', 'item:hold', useCommand({ objectId: 'torch-1' })],
    ['마셔', 'item:drink', useCommand({ objectId: 'pot-1' })],
  ] as const
  const inventory = [weapon(SHARP), armor(), torch(), makePotion()]

  it.each(cases)(
    '%s: error{internal}로 답하고 명령 type(%s)과 캐릭터 id만 한 번 로그한다',
    (_label, type, command) => {
      const h = setupItemUse({ inventory })

      const result = useWithEmptyDelegates(h)(command, actor)

      expect(result).toEqual(EMPTY_RESPONSE_ERROR)
      // 호출 전체 일치 — 두 번 남기거나 이름·메일 주소가 섞이면 깨진다.
      expect(h.logger.error.mock.calls).toEqual([
        [{ characterId: actor.characterId, type }, expect.any(String)],
      ])
    },
  )

  it.each(cases)('%s: 로거가 던져도 error{internal}이 나간다', (_label, _type, command) => {
    const h = setupItemUse({ inventory })
    h.logger.error.mockImplementation(() => {
      throw new Error('로거 고장')
    })

    expect(useWithEmptyDelegates(h)(command, actor)).toEqual(EMPTY_RESPONSE_ERROR)
    expect(h.logger.error).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['읽어', 'scr-1'],
    ['zap', 'wand-1'],
  ])('%s로 사람을 처치하면 빈 응답이 정상이라 오류도 로그도 없다', (_label, objectId) => {
    const victim = makeCharacter({
      _id: 'char-2',
      name: '피해자',
      accountId: 'acc-2',
      chaos: true,
      hpCurrent: 1,
    })
    const h = setupItemUse({
      character: { chaos: true },
      inventory: [makeScroll(), makeWand()],
      others: [victim],
      othersInCombat: true,
      reviveRoom: makeRoom({ roomId: 1008, name: '부활의 방' }),
    })

    const result = h.use(useCommand({ objectId, castTarget: '피해자' }), actor)

    expect(result).toBeUndefined()
    const toCaster = receivedBy(h.sendToCharacter, actor.characterId)
    expect(toCaster[0]).toMatchObject({ type: 'magic:cast', killed: true })
    expect(toCaster.filter((event) => event.type === 'error')).toEqual([])
    expect(h.logger.error).not.toHaveBeenCalled()
  })
})
