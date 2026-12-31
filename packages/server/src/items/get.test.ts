import { describe, it, expect } from 'vitest'
import {
  maxWeight,
  type CarrierState,
  type CreatureInstance,
  type ItemInstance,
  type RoomNode,
} from 'shared'
import {
  makeCreature,
  makeItem,
  makeRoom,
  flagsHex,
  NO_FLAGS,
} from '../world/roomFixtures.testutil.js'
import {
  MGUARD,
  MINVIS,
  OHIDDN,
  OINVIS,
  ONOTAK,
  OSCENE,
  PBLIND,
  PDINVI,
} from '../world/hexFlags.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import type { RoomTargetSelector } from '../world/roomTargetResolvers.js'
import { carryState } from './carryState.js'
import { resolveGet, type GetInput } from './get.js'

/**
 * 줍기 판정 게이트 — 오라클 `command2.c:694-810 get`의 `cmnd->num == 2` 분기(spec §3.3 1~8행).
 *
 * 각 거부 테스트는 검증 대상 게이트보다 **앞선 게이트를 전부 통과하는** 입력으로 만든다
 * (`.harness/rules/testing.md` 다층 guard 원칙). 기본 입력(`baseInput`)은 모든 게이트를 통과해
 * `money`가 되고, 각 테스트는 한 조건만 덧붙인다. 일반 아이템 게이트(7~10행)는
 * `items/get.object.test.ts`가 맡는다.
 */

/** 오라클 상수를 구현과 독립으로 옮겨 적는다 — mtype.h:103 CARETAKER, MONEY 타입 10. */
const CARETAKER_CLASS = 10
const MONEY_TYPE = 10
const STONE_VALUE = 1001

/** 템플릿 0 미러 금화(별칭 동전·돈·금, type 10). */
function makeCoin(instanceId: string, overrides: Partial<ItemInstance> = {}): ItemInstance {
  return {
    ...makeItem(instanceId, '금화 50개'),
    keys: ['동전', '돈', '금'],
    type: MONEY_TYPE,
    value: 50,
    ...overrides,
  }
}

function makeStone(value = STONE_VALUE): ItemInstance {
  return { ...makeItem('i-stone', '초인의 돌'), value, type: 13 }
}

function makeGuard(instanceId: string, name: string, extraBits: number[] = []): CreatureInstance {
  return makeCreature(instanceId, name, { flags: flagsHex(MGUARD, ...extraBits) })
}

/** 빈 소지 인벤의 실제 소지 상태 — 무게·개수 모두 여유가 있다. */
const ROOMY_CARRIER: CarrierState = carryState(
  { character: makeCharacter(), inventory: [] },
  NO_FLAGS,
)

/** 이름 지목 selector — 기존 `query`·`ordinal` 입력을 그대로 옮긴다. */
function byName(query: string, ordinal?: number): RoomTargetSelector {
  return ordinal === undefined ? { kind: 'name', query } : { kind: 'name', query, ordinal }
}

/** 개체 id 지목 selector. */
function byId(instanceId: string): RoomTargetSelector {
  return { kind: 'instance', instanceId }
}

function baseInput(room: RoomNode, overrides: Partial<GetInput> = {}): GetInput {
  return {
    room,
    selector: byName('동전'),
    observerFlags: NO_FLAGS,
    observerClass: 0,
    gold: 0,
    carrier: ROOMY_CARRIER,
    isQuestDone: () => false,
    ...overrides,
  }
}

describe('resolveGet — 성공(money)', () => {
  it('모든 게이트를 통과하면 room.items의 같은 참조를 money로 돌려준다', () => {
    const coin = makeCoin('i-coin')
    const room = makeRoom({ items: [coin] })

    const outcome = resolveGet(baseInput(room))

    expect(outcome).toEqual({ kind: 'money', item: coin })
    expect(outcome.kind === 'money' && outcome.item).toBe(coin)
  })

  it('별칭 돈으로도 줍는다', () => {
    const coin = makeCoin('i-coin')
    const room = makeRoom({ items: [coin] })

    expect(resolveGet(baseInput(room, { selector: byName('돈') }))).toEqual({
      kind: 'money',
      item: coin,
    })
  })

  it('서수로 같은 이름 금화 중 하나를 고른다(room.items 배열 순서)', () => {
    const first = makeCoin('i-1')
    const second = makeCoin('i-2')
    const room = makeRoom({ items: [first, second] })

    const outcome = resolveGet(baseInput(room, { selector: byName('동전', 2) }))

    expect(outcome.kind === 'money' && outcome.item).toBe(second)
  })

  it('OHIDDN 금화도 이름으로 줍는다(spec §3.3 주석)', () => {
    const coin = makeCoin('i-coin', { flags: flagsHex(OHIDDN) })
    const room = makeRoom({ items: [coin] })

    expect(resolveGet(baseInput(room)).kind).toBe('money')
  })

  it('room과 room.items를 변형하지 않는다', () => {
    const items = [makeCoin('i-1'), makeCoin('i-2')]
    const creatures = [makeCreature('c-1', '고블린')]
    const room = makeRoom({ items, creatures })
    const snapshot = structuredClone({ items, creatures })

    resolveGet(baseInput(room))

    expect(room.items).toBe(items)
    expect(room.creatures).toBe(creatures)
    expect({ items: room.items, creatures: room.creatures }).toEqual(snapshot)
  })

  it('gold + value가 정확히 Number.MAX_SAFE_INTEGER면 통과한다(경계)', () => {
    const coin = makeCoin('i-coin', { value: 10 })
    const room = makeRoom({ items: [coin] })

    expect(resolveGet(baseInput(room, { gold: Number.MAX_SAFE_INTEGER - 10 })).kind).toBe('money')
  })

  it('value 0 금화도 통과한다(0 이상의 안전한 정수)', () => {
    const room = makeRoom({ items: [makeCoin('i-coin', { value: 0 })] })

    expect(resolveGet(baseInput(room)).kind).toBe('money')
  })
})

describe('resolveGet — 1행 stone(초인의 돌)', () => {
  it('같은 서수로 매치한 초인의 돌이 value 1001이고 class < CARETAKER면 stone', () => {
    const room = makeRoom({ items: [makeStone(), makeCoin('i-coin')] })

    expect(resolveGet(baseInput(room))).toEqual({ kind: 'stone' })
  })

  it('초인의 돌의 value가 1001이 아니면 stone 게이트를 통과한다', () => {
    const room = makeRoom({ items: [makeStone(1000), makeCoin('i-coin')] })

    expect(resolveGet(baseInput(room)).kind).toBe('money')
  })

  it('돌 판정은 사용자가 친 서수를 재사용한다 — 서수 2면 돌 1개는 매치되지 않는다', () => {
    const second = makeCoin('i-2')
    const room = makeRoom({ items: [makeStone(), makeCoin('i-1'), second] })

    const outcome = resolveGet(baseInput(room, { selector: byName('동전', 2) }))

    expect(outcome.kind === 'money' && outcome.item).toBe(second)
  })

  it('class >= CARETAKER면 stone 게이트를 통과한다', () => {
    const room = makeRoom({ items: [makeStone(), makeCoin('i-coin')] })

    expect(resolveGet(baseInput(room, { observerClass: CARETAKER_CLASS })).kind).toBe('money')
  })
})

describe('resolveGet — 2행 guarded(MGUARD 몬스터)', () => {
  it('방에 MGUARD 몬스터가 있고 class < CARETAKER면 guarded{guardName}', () => {
    const room = makeRoom({
      items: [makeCoin('i-coin')],
      creatures: [makeCreature('c-plain', '고블린'), makeGuard('c-guard', '문지기')],
    })

    expect(resolveGet(baseInput(room))).toEqual({ kind: 'guarded', guardName: '문지기' })
  })

  it('MGUARD 몬스터가 여럿이면 첫 번째 이름을 싣는다(first_mon 순회)', () => {
    const room = makeRoom({
      items: [makeCoin('i-coin')],
      creatures: [makeGuard('c-1', '문지기'), makeGuard('c-2', '경비대장')],
    })

    expect(resolveGet(baseInput(room))).toEqual({ kind: 'guarded', guardName: '문지기' })
  })

  it('투명(MINVIS) 경비 몬스터도 방해한다(가시성 무관)', () => {
    const room = makeRoom({
      items: [makeCoin('i-coin')],
      creatures: [makeGuard('c-guard', '유령 경비', [MINVIS])],
    })

    expect(resolveGet(baseInput(room))).toEqual({ kind: 'guarded', guardName: '유령 경비' })
  })

  it('class >= CARETAKER면 guarded 게이트를 통과한다', () => {
    const room = makeRoom({
      items: [makeCoin('i-coin')],
      creatures: [makeGuard('c-guard', '문지기')],
    })

    expect(resolveGet(baseInput(room, { observerClass: CARETAKER_CLASS })).kind).toBe('money')
  })
})

describe('resolveGet — 3행 blind(PBLIND)', () => {
  it('stone·guarded를 통과한 관찰자가 PBLIND면 blind', () => {
    const room = makeRoom({ items: [makeCoin('i-coin')] })

    expect(resolveGet(baseInput(room, { observerFlags: flagsHex(PBLIND) }))).toEqual({
      kind: 'blind',
    })
  })
})

describe('resolveGet — 4행 not-found', () => {
  it('매치하는 아이템이 없으면 not-found', () => {
    const room = makeRoom({ items: [makeItem('i-sword', '단검')] })

    expect(resolveGet(baseInput(room))).toEqual({ kind: 'not-found' })
  })

  it('서수가 매치 수를 넘으면 not-found', () => {
    const room = makeRoom({ items: [makeCoin('i-coin')] })

    expect(resolveGet(baseInput(room, { selector: byName('동전', 2) }))).toEqual({
      kind: 'not-found',
    })
  })

  it('PDINVI 관찰자가 투명 금화를 고르면 not-found(command2.c:762)', () => {
    const room = makeRoom({ items: [makeCoin('i-invis', { flags: flagsHex(OINVIS) })] })

    expect(resolveGet(baseInput(room, { observerFlags: flagsHex(PDINVI) }))).toEqual({
      kind: 'not-found',
    })
  })
})

describe('resolveGet — OINVIS × 관찰자 PDINVI', () => {
  function invisAndVisibleRoom(): { room: RoomNode; visible: ItemInstance } {
    const visible = makeCoin('i-visible')
    const room = makeRoom({
      items: [makeCoin('i-invis', { flags: flagsHex(OINVIS) }), visible],
    })
    return { room, visible }
  }

  it('PDINVI 없는 관찰자의 동전 → 보이는 동전 money(투명 동전은 서수 슬롯을 차지하지 않음)', () => {
    const { room, visible } = invisAndVisibleRoom()

    const outcome = resolveGet(baseInput(room))

    expect(outcome).toEqual({ kind: 'money', item: visible })
    expect(outcome.kind === 'money' && outcome.item).toBe(visible)
  })

  it('PDINVI 관찰자의 동전 1 → 투명 동전이 선택돼 not-found', () => {
    const { room } = invisAndVisibleRoom()

    expect(
      resolveGet(baseInput(room, { observerFlags: flagsHex(PDINVI), selector: byName('동전', 1) })),
    ).toEqual({
      kind: 'not-found',
    })
  })

  it('PDINVI 관찰자의 동전 2 → 보이는 동전 money', () => {
    const { room, visible } = invisAndVisibleRoom()

    const outcome = resolveGet(
      baseInput(room, { observerFlags: flagsHex(PDINVI), selector: byName('동전', 2) }),
    )

    expect(outcome.kind === 'money' && outcome.item).toBe(visible)
  })
})

describe('resolveGet — 5행 not-takeable', () => {
  it('ONOTAK 금화는 not-takeable', () => {
    const room = makeRoom({ items: [makeCoin('i-coin', { flags: flagsHex(ONOTAK) })] })

    expect(resolveGet(baseInput(room))).toEqual({ kind: 'not-takeable' })
  })

  it('OSCENE 금화는 not-takeable', () => {
    const room = makeRoom({ items: [makeCoin('i-coin', { flags: flagsHex(OSCENE) })] })

    expect(resolveGet(baseInput(room))).toEqual({ kind: 'not-takeable' })
  })
})

describe('resolveGet — 6행 이후 비-MONEY 분기', () => {
  it('유효한 일반 아이템(type 5)은 object{item} — room.items의 같은 참조', () => {
    const thing = makeCoin('i-armor', { type: 5 })
    const room = makeRoom({ items: [thing] })

    const outcome = resolveGet(baseInput(room))

    expect(outcome).toEqual({ kind: 'object', item: thing })
    expect(outcome.kind === 'object' && outcome.item).toBe(thing)
  })

  it('type 15 아이템은 not-yet(D10)', () => {
    const room = makeRoom({ items: [makeCoin('i-board', { type: 15 })] })

    expect(resolveGet(baseInput(room))).toEqual({ kind: 'not-yet' })
  })

  it('questnum 1 아이템은 처음이면 object, 이미 완료했으면 quest-done', () => {
    const quest = makeCoin('i-quest', { type: 5, questnum: 1 })
    const room = makeRoom({ items: [quest] })

    expect(resolveGet(baseInput(room))).toEqual({ kind: 'object', item: quest })
    expect(resolveGet(baseInput(room, { isQuestDone: () => true }))).toEqual({ kind: 'quest-done' })
  })
})

describe('resolveGet — 7행 overflow(포트 전용)', () => {
  it('value가 음수면 overflow', () => {
    const room = makeRoom({ items: [makeCoin('i-coin', { value: -1 })] })

    expect(resolveGet(baseInput(room))).toEqual({ kind: 'overflow' })
  })

  it('value가 정수가 아니면 overflow', () => {
    const room = makeRoom({ items: [makeCoin('i-coin', { value: 1.5 })] })

    expect(resolveGet(baseInput(room))).toEqual({ kind: 'overflow' })
  })

  it('value가 안전한 정수를 넘으면 overflow', () => {
    const room = makeRoom({
      items: [makeCoin('i-coin', { value: Number.MAX_SAFE_INTEGER + 1 })],
    })

    expect(resolveGet(baseInput(room))).toEqual({ kind: 'overflow' })
  })

  it('gold + value가 Number.MAX_SAFE_INTEGER를 넘으면 overflow', () => {
    const room = makeRoom({ items: [makeCoin('i-coin', { value: 11 })] })

    expect(resolveGet(baseInput(room, { gold: Number.MAX_SAFE_INTEGER - 10 }))).toEqual({
      kind: 'overflow',
    })
  })

  // pickupMoney가 gold도 0 이상 정수로 단언하므로 게이트가 같은 계약을 먼저 거른다(던지기 전에 거부).
  it.each([
    ['음수', -1],
    ['소수', 1.5],
    ['NaN', Number.NaN],
  ])('gold가 %s면 overflow', (_label, gold) => {
    const room = makeRoom({ items: [makeCoin('i-coin')] })

    expect(resolveGet(baseInput(room, { gold }))).toEqual({ kind: 'overflow' })
  })
})

describe('resolveGet — 게이트 순서(조건 중첩)', () => {
  it('stone > guarded > blind — 조건을 하나씩 빼면 다음 게이트가 걸린다', () => {
    const coin = makeCoin('i-coin')
    const guard = makeGuard('c-guard', '문지기')
    const blindFlags = flagsHex(PBLIND)

    const all = makeRoom({ items: [makeStone(), coin], creatures: [guard] })
    expect(resolveGet(baseInput(all, { observerFlags: blindFlags }))).toEqual({ kind: 'stone' })

    const noStone = makeRoom({ items: [coin], creatures: [guard] })
    expect(resolveGet(baseInput(noStone, { observerFlags: blindFlags }))).toEqual({
      kind: 'guarded',
      guardName: '문지기',
    })

    const noGuard = makeRoom({ items: [coin] })
    expect(resolveGet(baseInput(noGuard, { observerFlags: blindFlags }))).toEqual({
      kind: 'blind',
    })
  })

  it('blind는 not-found보다 먼저다(매치 아이템이 없어도 blind)', () => {
    const room = makeRoom({ items: [] })

    expect(resolveGet(baseInput(room, { observerFlags: flagsHex(PBLIND) }))).toEqual({
      kind: 'blind',
    })
  })

  it('not-takeable > not-yet — ONOTAK인 비-MONEY 아이템은 not-takeable', () => {
    const room = makeRoom({
      items: [makeCoin('i-thing', { type: 5, flags: flagsHex(ONOTAK) })],
    })

    expect(resolveGet(baseInput(room))).toEqual({ kind: 'not-takeable' })
  })

  it('비-MONEY 분기는 금액을 보지 않는다 — type 5, value -1 아이템은 object', () => {
    const thing = makeCoin('i-thing', { type: 5, value: -1 })
    const room = makeRoom({ items: [thing] })

    expect(resolveGet(baseInput(room))).toEqual({ kind: 'object', item: thing })
  })

  it('MONEY는 무게·개수 게이트를 보지 않는다 — 소지 상한을 넘은 소지자도 money(D7)', () => {
    const coin = makeCoin('i-coin', { weight: 1 })
    const room = makeRoom({ items: [coin] })
    const full: CarrierState = {
      ...ROOMY_CARRIER,
      weightCarried: maxWeight(ROOMY_CARRIER.context),
      invCount: 151,
    }

    expect(resolveGet(baseInput(room, { carrier: full }))).toEqual({ kind: 'money', item: coin })
  })
})

/**
 * 개체 id 지목(`selector.kind === 'instance'`) — 버튼이 방 바닥 아이템을 정확히 지목하는 경로.
 *
 * 1~3행(돌·경비·실명)은 방·관찰자 게이트라 대상 해석보다 먼저다 — id 경로도 같다. 따라서 경비·실명
 * 상태에서는 **없는(오래된) id**도 not-found가 아니라 guarded·blind로 거부된다. 돌 판정은 사용자가 친
 * 서수가 없으므로 서수 1 기준이다. 해석된 아이템에는 4행 이후 판정이 이름 경로와 똑같이 적용된다.
 */
describe('resolveGet — instanceId 지목', () => {
  it('id로 해석한 금화는 room.items의 같은 참조를 money로 돌려준다', () => {
    const first = makeCoin('i-1')
    const second = makeCoin('i-2')
    const room = makeRoom({ items: [first, second] })

    const outcome = resolveGet(baseInput(room, { selector: byId('i-2') }))

    expect(outcome).toEqual({ kind: 'money', item: second })
    expect(outcome.kind === 'money' && outcome.item).toBe(second)
  })

  it('없는 id는 not-found', () => {
    const room = makeRoom({ items: [makeCoin('i-coin')] })

    expect(resolveGet(baseInput(room, { selector: byId('i-gone') }))).toEqual({
      kind: 'not-found',
    })
  })

  it('경비 몬스터가 있으면 없는 id도 guarded(경비가 대상 해석보다 먼저)', () => {
    const room = makeRoom({
      items: [makeCoin('i-coin')],
      creatures: [makeGuard('c-guard', '문지기')],
    })

    expect(resolveGet(baseInput(room, { selector: byId('i-gone') }))).toEqual({
      kind: 'guarded',
      guardName: '문지기',
    })
  })

  it('실명 관찰자는 없는 id도 blind(실명이 대상 해석보다 먼저)', () => {
    const room = makeRoom({ items: [makeCoin('i-coin')] })

    expect(
      resolveGet(baseInput(room, { selector: byId('i-gone'), observerFlags: flagsHex(PBLIND) })),
    ).toEqual({ kind: 'blind' })
  })

  it('돌 판정은 서수 1 기준 — 첫 번째 초인의 돌이 value 1001이면 stone', () => {
    const room = makeRoom({ items: [makeStone(), makeCoin('i-coin')] })

    expect(resolveGet(baseInput(room, { selector: byId('i-coin') }))).toEqual({ kind: 'stone' })
  })

  it('돌 판정은 서수 1 기준 — 첫 번째 돌이 1001이 아니면 두 번째 돌이 1001이어도 통과한다', () => {
    const coin = makeCoin('i-coin')
    const second: ItemInstance = { ...makeStone(), instanceId: 'i-stone-2' }
    const room = makeRoom({ items: [makeStone(1000), second, coin] })

    expect(resolveGet(baseInput(room, { selector: byId('i-coin') }))).toEqual({
      kind: 'money',
      item: coin,
    })
  })

  it('PDINVI 관찰자가 id로 투명 금화를 지목하면 not-found', () => {
    const room = makeRoom({ items: [makeCoin('i-invis', { flags: flagsHex(OINVIS) })] })

    expect(
      resolveGet(baseInput(room, { selector: byId('i-invis'), observerFlags: flagsHex(PDINVI) })),
    ).toEqual({ kind: 'not-found' })
  })

  it.each([
    { observer: 'PDINVI 없음', observerFlags: NO_FLAGS },
    { observer: 'PDINVI 있음', observerFlags: flagsHex(PDINVI) },
  ])(
    '숨은(OHIDDN) 금화의 id는 없는 id와 같은 not-found이고 이름으로는 줍는다 ($observer)',
    ({ observerFlags }) => {
      const coin = makeCoin('i-hidden', { flags: flagsHex(OHIDDN) })
      const room = makeRoom({ items: [coin] })
      const get = (selector: RoomTargetSelector) =>
        resolveGet(baseInput(room, { selector, observerFlags }))

      expect(get(byId('i-hidden'))).toEqual({ kind: 'not-found' })
      expect(get(byId('i-gone'))).toEqual({ kind: 'not-found' })
      const named = get(byName('동전'))
      expect(named).toEqual({ kind: 'money', item: coin })
      expect(named.kind === 'money' && named.item).toBe(coin)
    },
  )

  it.each([
    ['ONOTAK', ONOTAK],
    ['OSCENE', OSCENE],
  ])('id로 지목한 %s 금화는 not-takeable', (_label, bit) => {
    const room = makeRoom({ items: [makeCoin('i-coin', { flags: flagsHex(bit) })] })

    expect(resolveGet(baseInput(room, { selector: byId('i-coin') }))).toEqual({
      kind: 'not-takeable',
    })
  })

  it('id로 지목한 금화도 금액 범위를 넘으면 overflow', () => {
    const room = makeRoom({ items: [makeCoin('i-coin', { value: 11 })] })

    expect(
      resolveGet(baseInput(room, { selector: byId('i-coin'), gold: Number.MAX_SAFE_INTEGER - 10 })),
    ).toEqual({ kind: 'overflow' })
  })
})
