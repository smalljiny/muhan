import { describe, it, expect } from 'vitest'
import type { ObjectInstance, RoomNode, ShopAction } from 'shared'
import { ONOFIX } from '../items/flags.js'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { ARMOR, CONTAINER, KEY, MISSILE, POTION, SHARP } from '../items/taxonomy.js'
import { OINVIS, PDINVI } from '../world/hexFlags.js'
import { RPAWNS, RREPAI, RSHOPP } from '../world/roomFlags.js'
import {
  flagsHex,
  makeItem,
  makeRoom,
  NO_FLAGS,
  roomFlags,
} from '../world/roomFixtures.testutil.js'
import {
  checkShopGates,
  SHOP_MESSAGES,
  shopRejectMessage,
  type ShopGateInput,
  type ShopGatePhase,
} from './shopGates.js'

/**
 * 상점 거부 문구 표 — 오라클 command7.c(품목·사·팔아·가치)·command8.c(수리) print 인자 원문
 * (앞뒤 `\n`만 뺀다). 원문 대조: `iconv -f euc-kr -t utf-8 -c legacy/muhan/src/command7.c`.
 */
describe('SHOP_MESSAGES — command7.c·command8.c 원문', () => {
  it.each([
    // 품목 list(c7:139)·사 buy(c7:169)
    ['notShop', '여기는 상점이 아닙니다.'],
    ['noStock', '살 물건이 없습니다.'],
    ['buyWhat', '무엇을 사시려구요?'],
    ['notForSale', '그런 물건은 팔지 않습니다.'],
    ['buyNoGold', '돈도 없으면서... 외상사절!'],
    ['cannotCarry', '당신은 더이상 가질 수 없습니다.'],
    // 팔아 sell(c7:227)
    ['notPawnShop', '여기는 전당포가 아닙니다.'],
    ['sellWhat', '무엇을 파시려구요?'],
    ['notCarried', '당신은 그런 물건을 갖고 있지 않습니다.'],
    ['sellJunk', '전당포주인이 "그런 쓰레기는 안사요!"라고 말합니다.'],
    ['sellBound', '전당포주인이 "그런건 안사요!"라고 말합니다.'],
    ['sellHasContents', '전당포주인이 "그 안에 뭔가가 들어있군요."라고 말합니다.'],
    ['sellScrollPotion', '전당포주인이 "두루마기나 독약같은것은 안사요!"라고 말합니다.'],
    // 가치·가격 value(c7:294)
    ['valueNotHere', '전당포에 가셔서 물건의 가치를 알아보세요.'],
    ['valueWhat', '어떤 물건의 가치를 알고 싶으세요?'],
    // 수리 repair(c8:202)
    ['repairWhat', '무엇을 수리하시려구요?'],
    ['repairNotHere', '여기서는 수리할 수 없습니다.'],
    ['repairNoFix', '그것은 수리할수 없는 물건입니다.'],
    ['repairWrongType', '수리점 주인이 "무기나 방호구만 수리할 수 있네."라고 말합니다.'],
    ['repairNotWorn', '수리점 주인이 "그건 아직 멀쩡한데..."라고 말합니다.'],
    [
      'repairNoGold',
      '수리점 주인이 "공짜로는 수리해줄 수 없네. 돈을 더 벌어오게나.."라고 말합니다.',
    ],
  ] as const)('%s는 원문 "%s"이다', (key, expected) => {
    expect(SHOP_MESSAGES[key]).toBe(expected)
  })
})

describe('shopRejectMessage — 규칙 함수 거부 사유 → 원문', () => {
  it.each([
    ['buy', 'insufficient-gold', SHOP_MESSAGES.buyNoGold],
    ['buy', 'count-limit', SHOP_MESSAGES.cannotCarry],
    ['sell', 'low-value', SHOP_MESSAGES.sellJunk],
    ['sell', 'low-quality', SHOP_MESSAGES.sellJunk],
    ['sell', 'bound-item', SHOP_MESSAGES.sellBound],
    ['sell', 'non-empty-container', SHOP_MESSAGES.sellHasContents],
    ['sell', 'unsellable-type', SHOP_MESSAGES.sellScrollPotion],
    ['repair', 'insufficient-gold', SHOP_MESSAGES.repairNoGold],
  ] as const)('%s의 %s는 원문으로 옮긴다', (action, reason, expected) => {
    expect(shopRejectMessage(action, reason)).toBe(expected)
  })

  it('금화 부족은 사와 수리의 문구가 다르다(c7:200, c8:252)', () => {
    expect(shopRejectMessage('buy', 'insufficient-gold')).not.toBe(
      shopRejectMessage('repair', 'insufficient-gold'),
    )
  })

  it('사의 개수 초과와 무게 초과는 같은 문구다(c7:203-205 한 조건)', () => {
    expect(shopRejectMessage('buy', 'count-limit')).toBe(SHOP_MESSAGES.cannotCarry)
  })

  it.each([
    ['buy', 'invalid-input'],
    ['sell', 'invalid-input'],
    ['repair', 'invalid-input'],
    ['buy', 'low-value'],
    ['sell', 'insufficient-gold'],
    ['repair', 'count-limit'],
  ] as const)('%s의 %s는 원문이 없어 undefined다(핸들러가 internal로 다룬다)', (action, reason) => {
    expect(shopRejectMessage(action, reason)).toBeUndefined()
  })
})

// ── 판정 표 ──────────────────────────────────────────────────────────────────

/** 명령별로 전 단계 방 게이트를 통과하는 방 flags 비트. */
const PASSING_ROOM_BITS: Readonly<Record<ShopAction, readonly number[]>> = {
  list: [RSHOPP],
  buy: [RSHOPP],
  sell: [RPAWNS],
  value: [RPAWNS],
  repair: [RREPAI],
}

/** 창고 방 — 바닥에 '사과'·'긴칼'. 사의 기본 대상은 '긴칼'. */
function makeStockRoom(items = [makeItem('stock-apple', '사과'), makeItem('stock-sword', '긴칼')]) {
  return makeRoom({ roomId: 101, items })
}

/** 수리 게이트를 모두 통과하는 소지품 기본값 — 무기, ONOFIX 없음, 닳음(shotscur 0/shotsmax 100). */
function makeDagger(overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({
    _id: 'dagger',
    name: '단검',
    type: SHARP,
    shotscur: 0,
    shotsmax: 100,
    ...overrides,
  })
}

interface Scenario {
  readonly roomBits?: readonly number[]
  readonly target?: string | undefined
  readonly ordinal?: number
  readonly objectId?: string
  readonly stockRoom?: RoomNode | undefined
  readonly actorFlags?: string
  readonly dagger?: Partial<ObjectInstance>
  readonly inventory?: readonly ObjectInstance[]
}

const DEFAULT_TARGET: Readonly<Record<ShopAction, string | undefined>> = {
  list: undefined,
  buy: '긴칼',
  sell: '단검',
  value: '단검',
  repair: '단검',
}

function inputFor(action: ShopAction, scenario: Scenario = {}): ShopGateInput {
  return {
    action,
    roomFlags: roomFlags(...(scenario.roomBits ?? PASSING_ROOM_BITS[action])),
    target: 'target' in scenario ? scenario.target : DEFAULT_TARGET[action],
    ...(scenario.ordinal === undefined ? {} : { ordinal: scenario.ordinal }),
    ...(scenario.objectId === undefined ? {} : { objectId: scenario.objectId }),
    stockRoom: 'stockRoom' in scenario ? scenario.stockRoom : makeStockRoom(),
    actorFlags: scenario.actorFlags ?? NO_FLAGS,
    inventory: scenario.inventory ?? [
      makeObjectInstance({ _id: 'armor', name: '갑옷', equipped: true, slot: 0 }),
      makeDagger(scenario.dagger),
    ],
  }
}

/** 전 단계 → (통과하면) 후 단계까지 돌려 첫 거부 문구를 얻는다. 통과면 undefined. */
function rejectionOf(input: ShopGateInput): string | undefined {
  const pre = checkShopGates('pre', input)
  if (!pre.ok) return pre.message
  const post = checkShopGates('post', input, pre.resolution)
  return post.ok ? undefined : post.message
}

/** 거부가 난 단계 — 핸들러가 은신 해제 전에 멈추는지 후에 멈추는지를 정한다. */
function rejectingPhase(input: ShopGateInput): ShopGatePhase | undefined {
  const pre = checkShopGates('pre', input)
  if (!pre.ok) return 'pre'
  return checkShopGates('post', input, pre.resolution).ok ? undefined : 'post'
}

describe('checkShopGates — 명령별 판정 순서(스펙 §3.3)', () => {
  it.each([
    ['RSHOPP 아님', { roomBits: [] }, SHOP_MESSAGES.notShop],
    ['창고 방 없음', { stockRoom: undefined }, SHOP_MESSAGES.noStock],
  ] as const)('품목 — %s', (_label, scenario, expected) => {
    expect(rejectionOf(inputFor('list', scenario))).toBe(expected)
  })

  it.each([
    ['RSHOPP 아님', { roomBits: [RPAWNS, RREPAI] }, SHOP_MESSAGES.notShop],
    ['대상 없음', { target: undefined }, SHOP_MESSAGES.buyWhat],
    ['창고 방 없음', { stockRoom: undefined }, SHOP_MESSAGES.noStock],
    ['창고 미해석', { target: '방패' }, SHOP_MESSAGES.notForSale],
  ] as const)('사 — %s', (_label, scenario, expected) => {
    expect(rejectionOf(inputFor('buy', scenario))).toBe(expected)
  })

  it.each([
    ['RPAWNS 아님', { roomBits: [RSHOPP, RREPAI] }, SHOP_MESSAGES.notPawnShop],
    ['대상 없음', { target: undefined }, SHOP_MESSAGES.sellWhat],
    ['미해석', { target: '방패' }, SHOP_MESSAGES.notCarried],
  ] as const)('팔아 — %s', (_label, scenario, expected) => {
    expect(rejectionOf(inputFor('sell', scenario))).toBe(expected)
  })

  it.each([
    ['RPAWNS·RREPAI 둘 다 아님', { roomBits: [RSHOPP] }, SHOP_MESSAGES.valueNotHere],
    ['대상 없음', { target: undefined }, SHOP_MESSAGES.valueWhat],
    ['미해석', { target: '방패' }, SHOP_MESSAGES.notCarried],
  ] as const)('가치 — %s', (_label, scenario, expected) => {
    expect(rejectionOf(inputFor('value', scenario))).toBe(expected)
  })

  it.each([
    ['대상 없음', { target: undefined }, SHOP_MESSAGES.repairWhat],
    ['RREPAI 아님', { roomBits: [RSHOPP, RPAWNS] }, SHOP_MESSAGES.repairNotHere],
    ['미해석', { target: '방패' }, SHOP_MESSAGES.notCarried],
    ['ONOFIX', { dagger: { flags: flagsHex(ONOFIX) } }, SHOP_MESSAGES.repairNoFix],
    ['무기·방어구 아님', { dagger: { type: POTION } }, SHOP_MESSAGES.repairWrongType],
    ['아직 멀쩡', { dagger: { shotscur: 11, shotsmax: 100 } }, SHOP_MESSAGES.repairNotWorn],
  ] as const)('수리 — %s', (_label, scenario, expected) => {
    expect(rejectionOf(inputFor('repair', scenario))).toBe(expected)
  })

  it('수리는 대상 검사가 방 검사보다 먼저다(c8:214 → :219)', () => {
    expect(rejectionOf(inputFor('repair', { target: undefined, roomBits: [] }))).toBe(
      SHOP_MESSAGES.repairWhat,
    )
  })

  it('품목·사·팔아·가치는 방 검사가 대상 검사보다 먼저다', () => {
    expect(rejectionOf(inputFor('buy', { target: undefined, roomBits: [] }))).toBe(
      SHOP_MESSAGES.notShop,
    )
    expect(rejectionOf(inputFor('sell', { target: undefined, roomBits: [] }))).toBe(
      SHOP_MESSAGES.notPawnShop,
    )
    expect(rejectionOf(inputFor('value', { target: undefined, roomBits: [] }))).toBe(
      SHOP_MESSAGES.valueNotHere,
    )
  })

  it('사는 대상 검사가 창고 검사보다 먼저다(c7:185 → :189)', () => {
    expect(rejectionOf(inputFor('buy', { target: undefined, stockRoom: undefined }))).toBe(
      SHOP_MESSAGES.buyWhat,
    )
  })

  it.each([
    ['RPAWNS', [RPAWNS]],
    ['RREPAI', [RREPAI]],
    ['둘 다', [RPAWNS, RREPAI]],
  ] as const)('가치는 %s 방에서 통과한다', (_label, roomBits) => {
    expect(rejectionOf(inputFor('value', { roomBits }))).toBeUndefined()
  })

  it('빈 문자열 대상은 대상 없음과 같다', () => {
    expect(rejectionOf(inputFor('buy', { target: '' }))).toBe(SHOP_MESSAGES.buyWhat)
    expect(rejectionOf(inputFor('sell', { target: '' }))).toBe(SHOP_MESSAGES.sellWhat)
    expect(rejectionOf(inputFor('value', { target: '' }))).toBe(SHOP_MESSAGES.valueWhat)
    expect(rejectionOf(inputFor('repair', { target: '' }))).toBe(SHOP_MESSAGES.repairWhat)
  })

  it('품목은 대상 인자를 무시한다', () => {
    expect(rejectionOf(inputFor('list', { target: '없는물건' }))).toBeUndefined()
    expect(rejectionOf(inputFor('list', { target: '' }))).toBeUndefined()
  })

  it('OINVIS 창고 물건은 해석되지 않는다(PDINVI면 해석한다, find_obj)', () => {
    const stockRoom = makeStockRoom([makeItem('stock-ghost', '유령칼', flagsHex(OINVIS))])
    expect(rejectionOf(inputFor('buy', { target: '유령칼', stockRoom }))).toBe(
      SHOP_MESSAGES.notForSale,
    )
    expect(
      rejectionOf(inputFor('buy', { target: '유령칼', stockRoom, actorFlags: flagsHex(PDINVI) })),
    ).toBeUndefined()
  })

  it('착용품은 팔아·가치·수리 대상이 되지 않는다(find_obj(first_obj))', () => {
    for (const action of ['sell', 'value', 'repair'] as const) {
      expect(rejectionOf(inputFor(action, { target: '갑옷' }))).toBe(SHOP_MESSAGES.notCarried)
    }
  })

  it('OINVIS 소지품은 PDINVI가 없으면 해석되지 않는다', () => {
    const hidden = { dagger: { flags: flagsHex(OINVIS) } }
    expect(rejectionOf(inputFor('sell', hidden))).toBe(SHOP_MESSAGES.notCarried)
    expect(rejectionOf(inputFor('sell', { ...hidden, actorFlags: flagsHex(PDINVI) }))).toBe(
      undefined,
    )
  })

  it.each([
    ['MISSILE', { type: MISSILE }],
    ['ARMOR', { type: ARMOR }],
  ] as const)('수리는 %s 타입을 받는다', (_label, dagger) => {
    expect(rejectionOf(inputFor('repair', { dagger }))).toBeUndefined()
  })

  it.each([
    ['CONTAINER', CONTAINER],
    ['KEY', KEY],
  ] as const)('수리는 %s 타입을 무기·방어구 아님으로 거부한다', (_label, type) => {
    expect(rejectionOf(inputFor('repair', { dagger: { type } }))).toBe(
      SHOP_MESSAGES.repairWrongType,
    )
  })

  it.each([
    // shotsmax 100 → 경계 max(3, 10) = 10
    [10, 100, undefined],
    [11, 100, SHOP_MESSAGES.repairNotWorn],
    // shotsmax 39 → max(3, trunc(3.9)) = 3
    [3, 39, undefined],
    [4, 39, SHOP_MESSAGES.repairNotWorn],
    // shotsmax 0 → max(3, 0) = 3
    [3, 0, undefined],
    [4, 0, SHOP_MESSAGES.repairNotWorn],
  ] as const)('수리 멀쩡 경계: shotscur %i / shotsmax %i', (shotscur, shotsmax, expected) => {
    expect(rejectionOf(inputFor('repair', { dagger: { shotscur, shotsmax } }))).toBe(expected)
  })

  it('ONOFIX가 무기·방어구 검사보다 먼저다(c8:234 → :239)', () => {
    const dagger = { flags: flagsHex(ONOFIX), type: POTION, shotscur: 50 }
    expect(rejectionOf(inputFor('repair', { dagger }))).toBe(SHOP_MESSAGES.repairNoFix)
  })

  it('무기·방어구 검사가 멀쩡 검사보다 먼저다(c8:239 → :244)', () => {
    const dagger = { type: POTION, shotscur: 50 }
    expect(rejectionOf(inputFor('repair', { dagger }))).toBe(SHOP_MESSAGES.repairWrongType)
  })
})

describe('checkShopGates — 은신 해제 전·후 단계 경계(P4)', () => {
  it.each([
    // 품목: 해제 없음 — 모든 판정이 전 단계다.
    ['list', { roomBits: [] }, 'pre'],
    ['list', { stockRoom: undefined }, 'pre'],
    // 사: 모든 판정 뒤 해제(c7:211) — 판정 표의 모든 거부가 전 단계다.
    ['buy', { roomBits: [] }, 'pre'],
    ['buy', { target: undefined }, 'pre'],
    ['buy', { stockRoom: undefined }, 'pre'],
    ['buy', { target: '방패' }, 'pre'],
    // 팔아: 대상 인자 검사 뒤·해석 전 해제(c7:244).
    ['sell', { roomBits: [] }, 'pre'],
    ['sell', { target: undefined }, 'pre'],
    ['sell', { target: '방패' }, 'post'],
    // 가치: 대상 인자 검사 뒤·해석 전 해제(c7:312).
    ['value', { roomBits: [] }, 'pre'],
    ['value', { target: undefined }, 'pre'],
    ['value', { target: '방패' }, 'post'],
    // 수리: 해석 뒤·ONOFIX 전 해제(c8:232).
    ['repair', { target: undefined }, 'pre'],
    ['repair', { roomBits: [] }, 'pre'],
    ['repair', { target: '방패' }, 'pre'],
    ['repair', { dagger: { flags: flagsHex(ONOFIX) } }, 'post'],
    ['repair', { dagger: { type: POTION } }, 'post'],
    ['repair', { dagger: { shotscur: 50 } }, 'post'],
  ] as const)('%s 거부 %o는 %s 단계에서 난다', (action, scenario, phase) => {
    expect(rejectingPhase(inputFor(action, scenario))).toBe(phase)
  })
})

describe('checkShopGates — 물건 id 지목(팔아·가치·수리)', () => {
  /** 이름 없이 id만 준 시나리오. */
  const byId = (objectId: string, scenario: Scenario = {}): Scenario => ({
    ...scenario,
    target: undefined,
    objectId,
  })

  /** 두 단계를 돌려 해석한 물건. 거부면 던진다. */
  function objectOf(input: ShopGateInput): ObjectInstance | undefined {
    const pre = checkShopGates('pre', input)
    if (!pre.ok) throw new Error(pre.message)
    const post = checkShopGates('post', input, pre.resolution)
    if (!post.ok) throw new Error(post.message)
    return post.resolution.object
  }

  it.each(['sell', 'value', 'repair'] as const)(
    '%s는 id만 있어도 대상 검사를 통과하고 이름이 같은 물건 가운데 그 물건을 해석한다',
    (action) => {
      const second = makeDagger({ _id: 'dagger-2' })
      const input = inputFor(action, byId('dagger-2', { inventory: [makeDagger(), second] }))

      expect(objectOf(input)).toBe(second)
    },
  )

  it.each(['sell', 'value', 'repair'] as const)(
    '%s는 이름으로는 거부되는 OINVIS 소지품도 id로는 해석한다',
    (action) => {
      const ghost = makeDagger({ flags: flagsHex(OINVIS) })

      expect(rejectionOf(inputFor(action, { inventory: [ghost] }))).toBe(SHOP_MESSAGES.notCarried)
      expect(objectOf(inputFor(action, byId('dagger', { inventory: [ghost] })))).toBe(ghost)
    },
  )

  it.each([
    ['sell', '착용 중인', 'armor', 'post'],
    ['sell', '없는', 'nothing', 'post'],
    ['value', '착용 중인', 'armor', 'post'],
    ['value', '없는', 'nothing', 'post'],
    ['repair', '착용 중인', 'armor', 'pre'],
    ['repair', '없는', 'nothing', 'pre'],
  ] as const)('%s는 %s id(%s)를 %s 단계에서 거부한다', (action, _label, objectId, phase) => {
    const input = inputFor(action, byId(objectId))

    expect(rejectionOf(input)).toBe(SHOP_MESSAGES.notCarried)
    expect(rejectingPhase(input)).toBe(phase)
  })

  // 팔아와 가치는 방 검사가 먼저라 고치기 전에도 통과하는 회귀 시험이다. 수리는 대상 검사가 먼저라 아니다.
  it.each([
    ['sell', SHOP_MESSAGES.notPawnShop],
    ['value', SHOP_MESSAGES.valueNotHere],
    ['repair', SHOP_MESSAGES.repairNotHere],
  ] as const)('%s는 id가 있어도 방 검사의 거부가 그대로다', (action, message) => {
    const input = inputFor(action, byId('dagger', { roomBits: [] }))

    expect(rejectionOf(input)).toBe(message)
    expect(rejectingPhase(input)).toBe('pre')
  })
})

describe('checkShopGates — 통과 결과와 순수성', () => {
  it('품목 통과는 창고 방을 돌려준다', () => {
    const input = inputFor('list')
    const result = checkShopGates('pre', input)
    expect(result).toEqual({ ok: true, resolution: { stockRoom: input.stockRoom } })
    if (result.ok) expect(result.resolution.stockRoom).toBe(input.stockRoom)
    expect(checkShopGates('post', input, result.ok ? result.resolution : {}).ok).toBe(true)
  })

  it('사 통과는 창고 방과 창고 물건(라이브 참조)을 돌려준다', () => {
    const input = inputFor('buy')
    const result = checkShopGates('pre', input)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.resolution.stockRoom).toBe(input.stockRoom)
    expect(result.resolution.stockItem).toBe(input.stockRoom?.items[1])
    expect(result.resolution.object).toBeUndefined()
  })

  it.each(['sell', 'value'] as const)(
    '%s는 전 단계에서 해석하지 않고 후 단계에서 소지품 물건을 돌려준다',
    (action) => {
      const input = inputFor(action)
      const pre = checkShopGates('pre', input)
      expect(pre).toEqual({ ok: true, resolution: {} })
      const post = checkShopGates('post', input, pre.ok ? pre.resolution : {})
      expect(post.ok).toBe(true)
      if (post.ok) expect(post.resolution.object).toBe(input.inventory[1])
    },
  )

  it('수리는 전 단계에서 소지품 물건을 해석하고 후 단계가 그 물건을 판정한다', () => {
    const input = inputFor('repair')
    const pre = checkShopGates('pre', input)
    expect(pre.ok).toBe(true)
    if (!pre.ok) return
    expect(pre.resolution.object).toBe(input.inventory[1])
    const post = checkShopGates('post', input, pre.resolution)
    expect(post).toEqual({ ok: true, resolution: { object: input.inventory[1] } })
  })

  it('수리 후 단계에 해석 결과 없이 들어오면 표 순서 오류로 던진다', () => {
    expect(() => checkShopGates('post', inputFor('repair'), {})).toThrow(/순서 오류/)
  })

  it('서수로 n번째 창고 물건·소지품을 고른다', () => {
    const stockRoom = makeStockRoom([makeItem('stock-1', '긴칼'), makeItem('stock-2', '긴칼')])
    const buy = checkShopGates('pre', inputFor('buy', { stockRoom, ordinal: 2 }))
    expect(buy.ok && buy.resolution.stockItem).toBe(stockRoom.items[1])

    const second = makeDagger({ _id: 'dagger-2' })
    const inventory = [makeDagger(), second]
    const sellInput = inputFor('sell', { inventory, ordinal: 2 })
    const post = checkShopGates('post', sellInput, {})
    expect(post.ok && post.resolution.object).toBe(second)
  })

  it.each([
    ['list', {}],
    ['buy', {}],
    ['sell', {}],
    ['value', {}],
    ['repair', {}],
    ['buy', { target: '방패' }],
    ['repair', { dagger: { shotscur: 50 } }],
  ] as const)('%s 판정은 방 flags·창고·소지품을 변형하지 않는다 (%o)', (action, scenario) => {
    const input = inputFor(action, scenario)
    const before = structuredClone({
      roomFlags: input.roomFlags,
      stockItems: input.stockRoom?.items,
      inventory: input.inventory,
    })
    const pre = checkShopGates('pre', input)
    if (pre.ok) checkShopGates('post', input, pre.resolution)
    expect({
      roomFlags: input.roomFlags,
      stockItems: input.stockRoom?.items,
      inventory: input.inventory,
    }).toEqual(before)
  })
})
