import { describe, it, expect } from 'vitest'
import type { CreatureInstance, ObjectInstance } from 'shared'
import { MPURIT, MTRADE } from '../world/hexFlags.js'
import { flagsHex, makeCreature, NO_FLAGS } from '../world/roomFixtures.testutil.js'
import {
  makeObjectInstance,
  makeObjectTemplate,
  makeTemplateIndex,
} from './objectFixtures.testutil.js'
import { ONAMED } from './renameRemember.js'
import { ARMOR, MISC } from './taxonomy.js'
import { findTradeSlot, isTrader, isWornOut, judgeTrade, type TradeOutcome } from './trade.js'

/**
 * 교환 순수 판정 표 테스트 — 오라클 `trade`(command10.c:664-790)의 판정 순서와 문턱을 행마다 고정한다
 * (스펙 §1.1.1·§3.2·§3.10). 행 이름의 `// command10.c:<줄>`이 원본 줄 번호다.
 */

/** 원하는 아이템 A·B와 나머지 원하는 칸 채움용 C·D·E. */
const [A, B, C, D, E] = [201, 202, 203, 204, 205]
/** A와 이름·첫 별칭이 같고 번호만 다른 템플릿 — 첫 일치 칸이 이기는지 가린다. */
const A2 = 206
/** 별칭이 빈 원하는 아이템 — 종류까지 같아야 일치한다. */
const TOKEN = 207
/** 짝 칸 보상 번호. Q는 임무 보상, NEG는 음수 임무 번호 보상이다. */
const [R1, R2, R3, R4, R5, Q, NEG] = [301, 302, 303, 304, 305, 311, 312]
/** 인덱스에 없는 템플릿 번호. */
const MISSING = 999

const ginseng = { name: '산삼', keys: ['산삼', '약초'] }
const token = { name: '용사의 증표', keys: [], type: ARMOR }
const fang = { name: '지룡의 이빨', keys: ['이빨'] }

const templates = makeTemplateIndex([
  makeObjectTemplate({ objnum: A, ...ginseng }),
  makeObjectTemplate({ objnum: A2, ...ginseng }),
  makeObjectTemplate({ objnum: TOKEN, ...token }),
  makeObjectTemplate({ objnum: B, ...fang }),
  ...[C, D, E].map((objnum) =>
    makeObjectTemplate({ objnum, name: `물건${objnum}`, keys: [`별칭${objnum}`] }),
  ),
  ...[R1, R2, R3, R4, R5].map((objnum) =>
    makeObjectTemplate({ objnum, name: `보상${objnum}`, keys: [`보상${objnum}`] }),
  ),
  makeObjectTemplate({ objnum: Q, name: '낙석비전', questnum: 5 }),
  makeObjectTemplate({ objnum: NEG, name: '음수 임무', questnum: -1 }),
])

/** 교역 몬스터 — `carry` 기본값은 [A | 0 0 0 0 | R1]이다. */
function trader(
  carry: readonly number[] = [A, 0, 0, 0, 0, R1, 0, 0, 0, 0],
  overrides: Partial<CreatureInstance> = {},
): CreatureInstance {
  return makeCreature('mon-1', '허준', { flags: flagsHex(MTRADE), carry, ...overrides })
}

/** 내놓을 아이템 — 산삼(A와 일치), 충전 100/100이라 닳지 않았다. */
function offered(overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({ ...ginseng, shotscur: 100, shotsmax: 100, ...overrides })
}

const reward = (objnum: number): TradeOutcome => {
  const template = templates.get(objnum)
  if (template === undefined) throw new Error(`픽스처에 없는 템플릿 ${objnum}`)
  return { kind: 'reward', template }
}

/** 완료한 임무가 없는 사람. */
const isQuestDone = (): boolean => false

/** `carry` 키 자체가 없는 교역 몬스터. */
function traderWithoutCarry(): CreatureInstance {
  const { carry, ...rest } = trader()
  void carry
  return rest
}

interface Row {
  readonly name: string
  readonly creature?: CreatureInstance
  readonly object?: ObjectInstance
  /** 이미 완료한 임무 번호 — 없으면 아무것도 완료하지 않았다. */
  readonly done?: number
  readonly expected: TradeOutcome
}

const ROWS: readonly Row[] = [
  {
    name: 'T4 MTRADE 없는 몬스터 // command10.c:695-699',
    creature: trader(undefined, { flags: NO_FLAGS }),
    expected: { kind: 'not-trader' },
  },
  {
    name: 'T4 이웃 비트 MPURIT만 있는 몬스터 // command10.c:695-699',
    creature: trader(undefined, { flags: flagsHex(MPURIT) }),
    expected: { kind: 'not-trader' },
  },
  {
    name: 'T6 이름이 원하는 아이템과 같은 ONAMED 아이템 // command10.c:709-712',
    object: offered({ flags: flagsHex(ONAMED) }),
    expected: { kind: 'named' },
  },
  {
    name: 'T7 carry 전부 0 // command10.c:714-731',
    creature: trader(Array<number>(10).fill(0)),
    expected: { kind: 'no-stock' },
  },
  {
    name: 'T7 원하는 칸이 음수만 // command10.c:714-731',
    creature: trader([-1, -2, -3, -4, -5, R1, 0, 0, 0, 0]),
    expected: { kind: 'no-stock' },
  },
  {
    name: 'T7 원하는 칸은 0이고 짝 칸만 있음 // command10.c:714-731',
    creature: trader([0, 0, 0, 0, 0, A, R1, 0, 0, 0]),
    expected: { kind: 'no-stock' },
  },
  {
    name: 'T7 carry 키 부재 // command10.c:714-731',
    creature: traderWithoutCarry(),
    expected: { kind: 'no-stock' },
  },
  {
    name: 'T8 템플릿 없는 칸은 건너뛰고 칸 1이 일치 // command10.c:733-741',
    creature: trader([MISSING, A, 0, 0, 0, R1, R2, 0, 0, 0]),
    expected: reward(R2),
  },
  {
    name: 'T8 이름은 같고 첫 별칭이 다름 // command10.c:733-741',
    object: offered({ keys: ['약초', '산삼'] }),
    expected: { kind: 'not-wanted' },
  },
  {
    name: 'T8 첫 별칭은 같고 이름이 다름 // command10.c:733-741',
    object: offered({ name: '백년 산삼' }),
    expected: { kind: 'not-wanted' },
  },
  {
    name: 'T8 템플릿 번호가 달라도 이름·첫 별칭이 같음 // command10.c:733-741',
    object: offered({ objnum: 777, keys: ['산삼', '다른 둘째 별칭'] }),
    expected: reward(R1),
  },
  {
    name: 'T8 별칭이 빈 아이템은 종류가 다르면 불일치(포트 전용) // command10.c:737',
    creature: trader([TOKEN, 0, 0, 0, 0, R1, 0, 0, 0, 0]),
    object: offered({ ...token, type: 0 }),
    expected: { kind: 'not-wanted' },
  },
  {
    name: 'T8 별칭이 빈 아이템도 종류가 같으면 일치 // command10.c:737',
    creature: trader([TOKEN, 0, 0, 0, 0, R1, 0, 0, 0, 0]),
    object: offered(token),
    expected: reward(R1),
  },
  {
    name: 'T8 별칭이 있으면 종류가 달라도 일치 // command10.c:737',
    object: offered({ type: 0 }),
    expected: reward(R1),
  },
  {
    name: 'T8 번호가 다른 두 칸이 모두 일치하면 첫 칸이 이긴다 // command10.c:737-740',
    creature: trader([A2, A, 0, 0, 0, R1, R2, 0, 0, 0]),
    expected: reward(R1),
  },
  {
    name: 'T9 일치 칸 없음 // command10.c:743-744',
    object: offered(fang),
    expected: { kind: 'not-wanted' },
  },
  {
    name: 'T9 충전 10/100은 닳음 // command10.c:743-744',
    object: offered({ shotscur: 10 }),
    expected: { kind: 'not-wanted' },
  },
  {
    name: 'T9 충전 11/100은 통과 // command10.c:743-744',
    object: offered({ shotscur: 11 }),
    expected: reward(R1),
  },
  {
    name: 'T9 충전 0/0 비MISC는 닳음 // command10.c:743-744',
    object: offered({ shotscur: 0, shotsmax: 0, type: ARMOR }),
    expected: { kind: 'not-wanted' },
  },
  {
    name: 'T9 충전 0/0 MISC는 통과 // command10.c:743-744',
    object: offered({ shotscur: 0, shotsmax: 0, type: MISC }),
    expected: reward(R1),
  },
  {
    name: 'T10 짝 칸 0 // command10.c:746-755',
    creature: trader([A, B, 0, 0, 0, 0, R2, 0, 0, 0]),
    expected: { kind: 'no-reward' },
  },
  {
    name: 'T11 짝 템플릿 없음 // command10.c:756',
    creature: trader([A, 0, 0, 0, 0, MISSING, 0, 0, 0, 0]),
    expected: { kind: 'reward-missing', rewardObjnum: MISSING },
  },
  {
    name: 'T11 짝 칸 음수도 템플릿 없음이다 // command10.c:756',
    creature: trader([A, 0, 0, 0, 0, -7, 0, 0, 0, 0]),
    expected: { kind: 'reward-missing', rewardObjnum: -7 },
  },
  {
    name: 'T12 자리 보상 questnum 5, 이미 완료 // command10.c:758-761',
    creature: trader([A, 0, 0, 0, 0, Q, 0, 0, 0, 0]),
    done: 5,
    expected: { kind: 'quest-reward' },
  },
  {
    name: 'T12 자리 보상 questnum 5, 미완료 // command10.c:758-761',
    creature: trader([A, 0, 0, 0, 0, Q, 0, 0, 0, 0]),
    done: 4,
    expected: reward(Q),
  },
  {
    name: 'T12 자리 음수 questnum은 임무로 보지 않음(포트 관례) // command10.c:758-761',
    creature: trader([A, 0, 0, 0, 0, NEG, 0, 0, 0, 0]),
    done: -1,
    expected: reward(NEG),
  },
  {
    name: 'T13 정상 교환 // command10.c:762-772',
    expected: reward(R1),
  },
  {
    name: '중복 칸 [A, A, B]에서 B는 칸 2의 짝 // command10.c:714-726',
    creature: trader([A, A, B, 0, 0, R1, R2, R3, 0, 0]),
    object: offered(fang),
    expected: reward(R3),
  },
  {
    name: '중복 칸 [A, A, B]에서 A는 첫 칸의 짝 // command10.c:714-726',
    creature: trader([A, A, B, 0, 0, R1, R2, R3, 0, 0]),
    expected: reward(R1),
  },
]

describe('judgeTrade — 원본 줄 번호 대조 표', () => {
  it.each(ROWS)('$name', ({ creature = trader(), object = offered(), done, expected }) => {
    const outcome = judgeTrade({
      creature,
      object,
      templates,
      isQuestDone: (questnum) => questnum === done,
    })
    expect(outcome).toEqual(expected)
  })

  it('보상 템플릿은 인덱스의 참조 그대로다', () => {
    const outcome = judgeTrade({ creature: trader(), object: offered(), templates, isQuestDone })
    expect(outcome.kind === 'reward' && outcome.template).toBe(templates.get(R1))
  })
})

describe('judgeTrade — 판정 순서', () => {
  it('MTRADE 없음이 ONAMED보다 먼저다', () => {
    const creature = trader([], { flags: NO_FLAGS })
    const object = offered({ flags: flagsHex(ONAMED) })
    expect(judgeTrade({ creature, object, templates, isQuestDone })).toEqual({ kind: 'not-trader' })
  })

  it('ONAMED가 빈 판매 목록보다 먼저다', () => {
    const creature = trader(Array<number>(10).fill(0))
    const object = offered({ flags: flagsHex(ONAMED) })
    expect(judgeTrade({ creature, object, templates, isQuestDone })).toEqual({ kind: 'named' })
  })

  it('빈 판매 목록이 닳음보다 먼저다', () => {
    const creature = trader([])
    const object = offered({ shotscur: 0 })
    expect(judgeTrade({ creature, object, templates, isQuestDone })).toEqual({ kind: 'no-stock' })
  })

  it.each([0, MISSING, Q])('닳음이 짝 칸 %i 판정보다 먼저다', (pair) => {
    const creature = trader([A, 0, 0, 0, 0, pair, 0, 0, 0, 0])
    const object = offered({ shotscur: 10 })
    const outcome = judgeTrade({ creature, object, templates, isQuestDone: () => true })
    expect(outcome).toEqual({ kind: 'not-wanted' })
  })
})

describe('judgeTrade — carry 경계', () => {
  it('원하는 칸 다섯 개를 모두 쓰면 칸마다 자기 짝을 받는다', () => {
    const wanted = [A, B, C, D, E]
    const rewards = [R1, R2, R3, R4, R5]
    const creature = trader([...wanted, ...rewards])
    wanted.forEach((objnum, slot) => {
      const template = templates.get(objnum)
      const object = offered({ name: template?.name, keys: [...(template?.keys ?? [])] })
      const outcome = judgeTrade({ creature, object, templates, isQuestDone })
      expect(outcome).toEqual(reward(rewards[slot] ?? 0))
    })
  })

  it('길이 10 미만이면 누락된 짝 칸을 0으로 본다', () => {
    const creature = trader([A])
    expect(judgeTrade({ creature, object: offered(), templates, isQuestDone })).toEqual({
      kind: 'no-reward',
    })
  })

  it('원하는 칸은 있으나 모든 템플릿이 없으면 not-wanted다', () => {
    const creature = trader([MISSING, 0, 0, 0, 0, R1, 0, 0, 0, 0])
    expect(judgeTrade({ creature, object: offered(), templates, isQuestDone })).toEqual({
      kind: 'not-wanted',
    })
  })
})

describe('isTrader', () => {
  it('MTRADE(37) 비트만 본다', () => {
    expect(isTrader({ flags: flagsHex(MTRADE) })).toBe(true)
    expect(isTrader({ flags: flagsHex(MPURIT) })).toBe(false)
    expect(isTrader({ flags: NO_FLAGS })).toBe(false)
  })
})

describe('findTradeSlot', () => {
  it('빈칸 뒤의 칸도 자기 번호를 돌려준다', () => {
    expect(findTradeSlot([0, -1, A], offered(), templates)).toBe(2)
  })

  it('짝 칸(5..9)에만 있는 번호는 찾지 않는다', () => {
    expect(findTradeSlot([B, 0, 0, 0, 0, A], offered(), templates)).toBeUndefined()
  })

  it('빈 목록이면 undefined다', () => {
    expect(findTradeSlot([], offered(), templates)).toBeUndefined()
  })

  it('양쪽 모두 별칭이 없으면 이름만으로 일치한다', () => {
    const index = makeTemplateIndex([makeObjectTemplate({ objnum: A, name: '돌', keys: [] })])
    expect(findTradeSlot([A], { name: '돌', keys: [], type: ARMOR }, index)).toBe(0)
    expect(findTradeSlot([A], { name: '돌', keys: ['돌'], type: ARMOR }, index)).toBeUndefined()
  })
})

describe('isWornOut — shotscur <= trunc(shotsmax / 10) && type !== MISC', () => {
  it.each([
    { shotscur: 10, shotsmax: 100, type: ARMOR, expected: true },
    { shotscur: 11, shotsmax: 100, type: ARMOR, expected: false },
    // C 정수 나눗셈 — 19/10은 1이다.
    { shotscur: 1, shotsmax: 19, type: ARMOR, expected: true },
    { shotscur: 2, shotsmax: 19, type: ARMOR, expected: false },
    { shotscur: 0, shotsmax: 9, type: ARMOR, expected: true },
    { shotscur: 1, shotsmax: 9, type: ARMOR, expected: false },
    // 음수는 0 쪽으로 절단한다 — -5/10은 0이다(내림이면 -1).
    { shotscur: 0, shotsmax: -5, type: ARMOR, expected: true },
    { shotscur: 0, shotsmax: 0, type: ARMOR, expected: true },
    { shotscur: 0, shotsmax: 0, type: MISC, expected: false },
  ])('$shotscur/$shotsmax type $type → $expected', ({ expected, ...object }) => {
    expect(isWornOut(object)).toBe(expected)
  })
})
