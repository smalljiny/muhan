import { describe, it, expect } from 'vitest'
import {
  HOLD_REJECT_CODES,
  READY_REJECT_CODES,
  REMOVE_REJECT_CODES,
  WEAR_REJECT_CODES,
  type HoldRejectCode,
  type ReadyRejectCode,
  type RemoveRejectCode,
  type WearRejectCode,
} from '../../items/equip.js'
import { EQUIPMENT_REJECT_CODES, type EquipmentRejectCode } from './equipment.js'
import {
  EQUIPMENT_REJECT_MESSAGES,
  HOLD_REJECT_MESSAGES,
  READY_REJECT_MESSAGES,
  REMOVE_REJECT_MESSAGES,
  WEAR_REJECT_MESSAGES,
  type RejectMessageContext,
} from './equipMessages.js'

/**
 * 착용 계열 명령의 거부 코드 → 오라클 원문 문구 표(스펙 D7·§3.3, "거부 코드와 원문 매핑"). 명령마다 모든 코드의
 * 문구를 `toBe`로 고정하고, 표의 코드 집합이 그 명령의 코드 배열과 같은지 본다 — 코드가 늘었는데 행이 빠지면
 * 집합 단언이 실패한다. 이름이 들어가는 문구는 조사를 병기한다.
 */

interface Row<C extends string> {
  readonly code: C
  readonly ctx: RejectMessageContext
  readonly expected: string
}

const ITEM = { itemName: '갑옷' }

const WEAR_ROWS: readonly Row<WearRejectCode>[] = [
  {
    code: 'not-found-name',
    ctx: { input: '사과' },
    expected: '당신은 사과을(를) 가지고 있지 않습니다.',
  },
  { code: 'not-found-id', ctx: {}, expected: '당신은 그것을 가지고 있지 않습니다.' },
  { code: 'not-wearable', ctx: ITEM, expected: '갑옷은(는) 입는 물건이 아닙니다.' },
  { code: 'mage-armor', ctx: ITEM, expected: '도술사, 불제자들은 사용할수 없습니다.' },
  { code: 'male-only', ctx: ITEM, expected: '갑옷은(는) 남자들만 입을 수 있습니다.' },
  { code: 'female-only', ctx: ITEM, expected: '갑옷은(는) 여자들만 입을 수 있습니다.' },
  { code: 'level', ctx: ITEM, expected: '당신의 능력으로는 사용할 수 없는 물건입니다.' },
  { code: 'married-only', ctx: ITEM, expected: '갑옷은(는) 결혼한 사람들만 입을 수 있습니다.' },
  { code: 'neck-full', ctx: ITEM, expected: '더이상 목에 걸 수 없습니다.' },
  { code: 'finger-full', ctx: ITEM, expected: '더이상 손가락에 낄 수 없습니다.' },
  {
    code: 'occupied-head',
    ctx: { ...ITEM, occupantName: '투구' },
    expected: '당신은 이미 투구을(를) 머리에 쓰고 있습니다.',
  },
  {
    code: 'occupied',
    ctx: { ...ITEM, occupantName: '바지' },
    expected: '당신은 이미 바지을(를) 입고 있습니다.',
  },
  { code: 'broken', ctx: ITEM, expected: '갑옷은(는) 부서져서 입을 수 없게 되었습니다.' },
  { code: 'class', ctx: ITEM, expected: '갑옷은(는) 당신의 직업에 맞지 않습니다.' },
  { code: 'size', ctx: ITEM, expected: '갑옷이(가) 당신 몸에 맞지 않습니다.' },
  { code: 'nothing-to-wear', ctx: {}, expected: '당신은 입을 물건을 가지고 있지 않습니다.' },
]

describe('WEAR_REJECT_MESSAGES — 입어', () => {
  it.each(WEAR_ROWS)('$code → 오라클 원문', ({ code, ctx, expected }) => {
    expect(WEAR_REJECT_MESSAGES[code](ctx)).toBe(expected)
  })

  it('표의 코드 집합이 입어 코드 배열과 같다', () => {
    expect(new Set(WEAR_ROWS.map((row) => row.code))).toEqual(new Set(WEAR_REJECT_CODES))
  })
})

const REMOVE_ROWS: readonly Row<RemoveRejectCode>[] = [
  // 이름·id 지목 실패가 같은 문구다(D17) — 원문이 입력을 쓰지 않는다.
  { code: 'not-worn', ctx: { input: '사과' }, expected: '당신은 그것을 입고 있지 않습니다.' },
  {
    code: 'cursed',
    ctx: ITEM,
    expected: '이쿠! 그것이 몸에서 떨어지지 않습니다! 저주받은 물건 같군요.',
  },
  { code: 'nothing-worn', ctx: {}, expected: '당신은 걸치고 있는게 아무것도 없습니다.' },
]

describe('REMOVE_REJECT_MESSAGES — 벗어', () => {
  it.each(REMOVE_ROWS)('$code → 오라클 원문', ({ code, ctx, expected }) => {
    expect(REMOVE_REJECT_MESSAGES[code](ctx)).toBe(expected)
  })

  it('표의 코드 집합이 벗어 코드 배열과 같다', () => {
    expect(new Set(REMOVE_ROWS.map((row) => row.code))).toEqual(new Set(REMOVE_REJECT_CODES))
  })
})

const WEAPON = { itemName: '장검' }

const READY_ROWS: readonly Row<ReadyRejectCode>[] = [
  // 이름·id 지목 실패가 같은 문구다(D17) — 원문이 입력을 쓰지 않는다.
  {
    code: 'not-found',
    ctx: { input: '사과' },
    expected: '당신은 그런 물건을 가지고 있지 않습니다.',
  },
  { code: 'not-wieldable', ctx: WEAPON, expected: '당신은 그것을 무장할 수 없습니다.' },
  { code: 'mage-weapon', ctx: WEAPON, expected: '도술사, 불제자는 사용할수 없습니다.' },
  { code: 'male-only', ctx: WEAPON, expected: '장검은(는) 남자들만 무장할 수 있습니다.' },
  { code: 'female-only', ctx: WEAPON, expected: '장검은(는) 여자들만 무장할 수 있습니다.' },
  {
    code: 'occupied',
    ctx: { ...WEAPON, occupantName: '단검' },
    expected: '당신은 이미 단검을(를) 무장하고 있습니다.',
  },
  { code: 'class', ctx: WEAPON, expected: '장검은(는) 당신의 직업에 맞지 않습니다.' },
  { code: 'size', ctx: WEAPON, expected: '장검은(는) 당신의 몸 크기와 맞지 않습니다.' },
  { code: 'level', ctx: WEAPON, expected: '당신의 능력으로는 사용할 수 없는 무기입니다.' },
  { code: 'bound-other', ctx: WEAPON, expected: '다른 사람의 물건은 사용할 수 없습니다.' },
]

describe('READY_REJECT_MESSAGES — 무장', () => {
  it.each(READY_ROWS)('$code → 오라클 원문', ({ code, ctx, expected }) => {
    expect(READY_REJECT_MESSAGES[code](ctx)).toBe(expected)
  })

  it('표의 코드 집합이 무장 코드 배열과 같다', () => {
    expect(new Set(READY_ROWS.map((row) => row.code))).toEqual(new Set(READY_REJECT_CODES))
  })
})

const HELD_ITEM = { itemName: '횃불' }

const HOLD_ROWS: readonly Row<HoldRejectCode>[] = [
  // 이름·id 지목 실패가 같은 문구다(D17) — 원문이 입력을 쓰지 않는다.
  { code: 'not-found', ctx: { input: '사과' }, expected: '당신은 그런 것을 가지고 있지 않습니다.' },
  { code: 'not-holdable', ctx: HELD_ITEM, expected: '당신은 그것을 쥘 수 없습니다.' },
  { code: 'held-occupied', ctx: HELD_ITEM, expected: '당신은 이미 다른것을 쥐고 있습니다.' },
  { code: 'class', ctx: HELD_ITEM, expected: '횃불은(는) 당신의 직업에 맞지 않습니다.' },
]

describe('HOLD_REJECT_MESSAGES — 쥐어', () => {
  it.each(HOLD_ROWS)('$code → 오라클 원문', ({ code, ctx, expected }) => {
    expect(HOLD_REJECT_MESSAGES[code](ctx)).toBe(expected)
  })

  it('표의 코드 집합이 쥐어 코드 배열과 같다', () => {
    expect(new Set(HOLD_ROWS.map((row) => row.code))).toEqual(new Set(HOLD_REJECT_CODES))
  })
})

const EQUIPMENT_ROWS: readonly Row<EquipmentRejectCode>[] = [
  // command3.c:617-620 — 실명보다 먼저 판정한다.
  { code: 'nothing-worn', ctx: {}, expected: '당신은 걸치고 있는게 아무것도 없습니다.' },
  // 621-626
  {
    code: 'blind',
    ctx: {},
    expected: '당신은 아무것도 볼수가 없습니다. 당신은 눈이 멀어 있습니다.',
  },
]

describe('EQUIPMENT_REJECT_MESSAGES — 장비', () => {
  it.each(EQUIPMENT_ROWS)('$code → 오라클 원문', ({ code, ctx, expected }) => {
    expect(EQUIPMENT_REJECT_MESSAGES[code](ctx)).toBe(expected)
  })

  it('표의 코드 집합이 장비 코드 배열과 같다', () => {
    expect(new Set(EQUIPMENT_ROWS.map((row) => row.code))).toEqual(new Set(EQUIPMENT_REJECT_CODES))
  })
})
