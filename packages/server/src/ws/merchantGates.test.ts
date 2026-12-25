import { describe, expect, it } from 'vitest'
import type { RoomNode } from 'shared'
import { makeObjectTemplate, makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { MINVIS, MPURIT, OINVIS, PDINVI } from '../world/hexFlags.js'
import { flagsHex, makeCreature, makeRoom, NO_FLAGS } from '../world/roomFixtures.testutil.js'
import {
  checkMerchantGates,
  MERCHANT_MESSAGES,
  merchantRejectMessage,
  type MerchantGateInput,
} from './merchantGates.js'

/**
 * 몬스터 상점 판정 표 — 원본 command10.c `selection`(:597-640)·`purchase`(:492-561) 순서(스펙 §3.2).
 * 각 거부는 앞 단계를 모두 통과하는 입력으로 검증한다(다층 guard). 개수·무게·금화는 핸들러가 이어서 판정한다.
 */

const dagger = makeObjectTemplate({ objnum: 10, name: '단검', keys: ['칼'], value: 5 })
const potion = makeObjectTemplate({ objnum: 20, name: '회복약', value: 100 })
const cloak = makeObjectTemplate({ objnum: 30, name: '단도', flags: flagsHex(OINVIS), value: 40 })
const templates = makeTemplateIndex([dagger, potion, cloak])

const merchant = makeCreature('m1', '문주', {
  flags: flagsHex(MPURIT),
  carry: [10, 999, 20, 0, 0, 0, 0, 0, 0, 0],
})
const plain = makeCreature('m2', '문지기', { carry: [10, 20] })
const emptyMerchant = makeCreature('m3', '장사꾼', { flags: flagsHex(MPURIT), carry: [0, 0, 0] })

function roomWith(...creatures: RoomNode['creatures']): RoomNode {
  return makeRoom({ creatures: [...creatures] })
}

function input(overrides: Partial<MerchantGateInput> = {}): MerchantGateInput {
  return {
    action: 'buy',
    room: roomWith(merchant, plain, emptyMerchant),
    merchant: '문주',
    target: '단검',
    actorFlags: NO_FLAGS,
    templates,
    ...overrides,
  }
}

describe('MERCHANT_MESSAGES — command10.c 원문', () => {
  it.each([
    ['listWho', '누구의 물건을 봅니까?'],
    ['listNoSuchPerson', '그런 사람은 없습니다.'],
    ['buyWhat', '무엇을 구입하시려구요?'],
    ['buyUsage', '사용법: <괴물이름> <물건> 구입'],
    ['buyNotHere', '그것은 여기 없습니다.'],
    ['cannotCarry', '당신은 더이상 가질 수 없습니다.'],
  ] as const)('%s는 원문 "%s"이다', (key, expected) => {
    expect(MERCHANT_MESSAGES[key]).toBe(expected)
  })

  it('몬스터 이름을 넣는 문구는 이름을 보간하고 조사를 받침에 맞춘다', () => {
    expect(MERCHANT_MESSAGES.listNotMerchant('문지기')).toBe('문지기는 아무것도 없습니다.')
    expect(MERCHANT_MESSAGES.listNotMerchant('장사꾼')).toBe('장사꾼은 아무것도 없습니다.')
    expect(MERCHANT_MESSAGES.listNoStock('장사꾼')).toBe('장사꾼은 팔 물건이 없습니다.')
    expect(MERCHANT_MESSAGES.listNoStock('문주')).toBe('문주는 팔 물건이 없습니다.')
    expect(MERCHANT_MESSAGES.buyNotMerchant('문지기')).toBe(
      '당신은 문지기에게서 물건을 구입할 수 없습니다.',
    )
    expect(MERCHANT_MESSAGES.buyNoStock('장사꾼')).toBe('장사꾼은 팔 물건을 갖고 있지 않습니다.')
    expect(MERCHANT_MESSAGES.buyNotCarried('문주')).toBe(
      '문주가 "미안합니다. 그런 물건은 갖고 있지 않습니다."라고 말합니다.',
    )
    expect(MERCHANT_MESSAGES.noGold('문주', 100)).toBe(
      '문주가 "100냥입니다. 깎아줄순 없습니다."라고 말합니다.',
    )
    expect(MERCHANT_MESSAGES.buyNoStock('문주')).toBe('문주는 팔 물건을 갖고 있지 않습니다.')
    expect(MERCHANT_MESSAGES.buyNotCarried('장사꾼')).toBe(
      '장사꾼이 "미안합니다. 그런 물건은 갖고 있지 않습니다."라고 말합니다.',
    )
    expect(MERCHANT_MESSAGES.noGold('장사꾼', 100)).toBe(
      '장사꾼이 "100냥입니다. 깎아줄순 없습니다."라고 말합니다.',
    )
  })
})

describe('merchantRejectMessage — purchase() 거부 사유 → 원문', () => {
  it('금화 부족은 몬스터 대사로 가격을 싣는다', () => {
    expect(merchantRejectMessage('insufficient-gold', '문주', 100)).toBe(
      MERCHANT_MESSAGES.noGold('문주', 100),
    )
  })

  it('개수 초과는 "당신은 더이상 가질 수 없습니다."이다', () => {
    expect(merchantRejectMessage('count-limit', '문주', 100)).toBe(MERCHANT_MESSAGES.cannotCarry)
  })

  it('원문이 없는 사유는 undefined다', () => {
    expect(merchantRejectMessage('invalid-input', '문주', 100)).toBeUndefined()
  })
})

describe('checkMerchantGates — 선택(list) 4단계', () => {
  const list = (overrides: Partial<MerchantGateInput> = {}): MerchantGateInput =>
    input({ action: 'list', target: undefined, ...overrides })

  it.each([undefined, ''])('1. 몬스터 인자 없음(%j) → "누구의 물건을 봅니까?"', (name) => {
    expect(checkMerchantGates(list({ merchant: name }))).toEqual({
      ok: false,
      message: MERCHANT_MESSAGES.listWho,
    })
  })

  it('2. 몬스터 미해석 → "그런 사람은 없습니다."', () => {
    expect(checkMerchantGates(list({ merchant: '없는놈' }))).toEqual({
      ok: false,
      message: MERCHANT_MESSAGES.listNoSuchPerson,
    })
  })

  it('2. 서수가 후보 수를 넘으면 미해석이다', () => {
    expect(checkMerchantGates(list({ merchant: '문주', merchantOrdinal: 2 }))).toEqual({
      ok: false,
      message: MERCHANT_MESSAGES.listNoSuchPerson,
    })
  })

  it('2. 투명(MINVIS) 몬스터는 PDINVI 없는 관찰자에게 미해석이다', () => {
    const hidden = makeCreature('m9', '문주', { flags: flagsHex(MPURIT, MINVIS), carry: [10] })
    expect(checkMerchantGates(list({ room: roomWith(hidden) }))).toEqual({
      ok: false,
      message: MERCHANT_MESSAGES.listNoSuchPerson,
    })
    expect(
      checkMerchantGates(list({ room: roomWith(hidden), actorFlags: flagsHex(PDINVI) })).ok,
    ).toBe(true)
  })

  it('3. MPURIT 아님 → "{M}는 아무것도 없습니다."', () => {
    expect(checkMerchantGates(list({ merchant: '문지기' }))).toEqual({
      ok: false,
      message: MERCHANT_MESSAGES.listNotMerchant('문지기'),
    })
  })

  it('4. 판매 항목 없음 → "{M}은 팔 물건이 없습니다."', () => {
    expect(checkMerchantGates(list({ merchant: '장사꾼' }))).toEqual({
      ok: false,
      message: MERCHANT_MESSAGES.listNoStock('장사꾼'),
    })
  })

  it('4. carry가 없는 몬스터도 판매 항목 없음이다', () => {
    const bare = makeCreature('m4', '장사꾼', { flags: flagsHex(MPURIT) })
    expect(checkMerchantGates(list({ room: roomWith(bare), merchant: '장사꾼' }))).toEqual({
      ok: false,
      message: MERCHANT_MESSAGES.listNoStock('장사꾼'),
    })
  })

  it('통과 → 몬스터와 슬롯 순서 판매 항목(해석 실패 칸 null)을 싣는다', () => {
    const result = checkMerchantGates(list({ target: '무시', ordinal: 5 }))
    expect(result).toEqual({
      ok: true,
      resolution: { creature: merchant, stock: [dagger, null, potion] },
    })
  })

  it('몬스터 서수로 같은 이름의 두 번째 몬스터를 고른다', () => {
    const second = makeCreature('m5', '문주', { flags: flagsHex(MPURIT), carry: [20] })
    const result = checkMerchantGates(
      list({ room: roomWith(merchant, second), merchantOrdinal: 2 }),
    )
    expect(result).toEqual({ ok: true, resolution: { creature: second, stock: [potion] } })
  })
})

describe('checkMerchantGates — 구입(buy) 6단계', () => {
  it.each([undefined, ''])('1. 몬스터 인자 없음(%j) → "무엇을 구입하시려구요?"', (name) => {
    expect(checkMerchantGates(input({ merchant: name, target: undefined }))).toEqual({
      ok: false,
      message: MERCHANT_MESSAGES.buyWhat,
    })
  })

  it('1. 몬스터 인자 없음은 물건 인자가 있어도 먼저다', () => {
    expect(checkMerchantGates(input({ merchant: undefined, target: '단검' }))).toEqual({
      ok: false,
      message: MERCHANT_MESSAGES.buyWhat,
    })
  })

  it.each([undefined, ''])('2. 물건 인자 없음(%j) → 사용법', (target) => {
    expect(checkMerchantGates(input({ target }))).toEqual({
      ok: false,
      message: MERCHANT_MESSAGES.buyUsage,
    })
  })

  it('2. 물건 인자 없음은 몬스터 해석보다 먼저다(없는 몬스터여도 사용법)', () => {
    expect(checkMerchantGates(input({ merchant: '없는놈', target: undefined }))).toEqual({
      ok: false,
      message: MERCHANT_MESSAGES.buyUsage,
    })
  })

  it('3. 몬스터 미해석 → "그것은 여기 없습니다."', () => {
    expect(checkMerchantGates(input({ merchant: '없는놈' }))).toEqual({
      ok: false,
      message: MERCHANT_MESSAGES.buyNotHere,
    })
  })

  it('4. MPURIT 아님 → "당신은 {m}에게서 물건을 구입할 수 없습니다."', () => {
    expect(checkMerchantGates(input({ merchant: '문지기' }))).toEqual({
      ok: false,
      message: MERCHANT_MESSAGES.buyNotMerchant('문지기'),
    })
  })

  it('5. 판매 항목 없음 → "{M}은/는 팔 물건을 갖고 있지 않습니다."', () => {
    expect(checkMerchantGates(input({ merchant: '장사꾼' }))).toEqual({
      ok: false,
      message: MERCHANT_MESSAGES.buyNoStock('장사꾼'),
    })
  })

  it('6. 물건 미해석 → 몬스터 대사 "미안합니다…"', () => {
    expect(checkMerchantGates(input({ target: '갑옷' }))).toEqual({
      ok: false,
      message: MERCHANT_MESSAGES.buyNotCarried('문주'),
    })
  })

  it('6. 물건 서수가 후보 수를 넘으면 미해석이다', () => {
    expect(checkMerchantGates(input({ target: '단검', ordinal: 2 }))).toEqual({
      ok: false,
      message: MERCHANT_MESSAGES.buyNotCarried('문주'),
    })
  })

  it('6. OINVIS 물건은 PDINVI 없는 관찰자의 매칭에서 빠지고 서수도 쓰지 않는다', () => {
    const seller = makeCreature('m6', '문주', { flags: flagsHex(MPURIT), carry: [30, 10] })
    const room = roomWith(seller)
    // '단' 접두는 단도(OINVIS)·단검 둘에 맞는다. 관찰자가 PDINVI가 없으면 단도는 후보가 아니라 1번째가 단검이다.
    expect(checkMerchantGates(input({ room, target: '단' }))).toEqual({
      ok: true,
      resolution: { creature: seller, stock: [cloak, dagger], template: dagger },
    })
    expect(checkMerchantGates(input({ room, target: '단도' }))).toEqual({
      ok: false,
      message: MERCHANT_MESSAGES.buyNotCarried('문주'),
    })
    expect(checkMerchantGates(input({ room, target: '단', actorFlags: flagsHex(PDINVI) }))).toEqual(
      {
        ok: true,
        resolution: { creature: seller, stock: [cloak, dagger], template: cloak },
      },
    )
  })

  it('통과 → 별칭 접두로도 매칭하고 매진 칸은 매칭에서 뺀다', () => {
    expect(checkMerchantGates(input({ target: '칼' }))).toEqual({
      ok: true,
      resolution: { creature: merchant, stock: [dagger, null, potion], template: dagger },
    })
    expect(checkMerchantGates(input({ target: '회' }))).toEqual({
      ok: true,
      resolution: { creature: merchant, stock: [dagger, null, potion], template: potion },
    })
  })

  it('입력(방·몬스터 carry)을 바꾸지 않는다', () => {
    const room = roomWith(merchant)
    const before = JSON.stringify({ creatures: room.creatures })
    checkMerchantGates(input({ room }))
    expect(JSON.stringify({ creatures: room.creatures })).toBe(before)
  })
})
