import { describe, expect, it } from 'vitest'
import type { ServerEvent } from 'shared'

import { describeEvent } from './describeEvent'
import { describeShopEvent } from './describeShopEvent'
import { shopTable, type ShopListEvent } from './logTable'

// 상점 품목·결과·관찰 이벤트의 로그 문구 표(shop-commands 스펙 §3.6·플랜 P2·T9.3). 원문 줄 번호는
// legacy/muhan/src/command7.c(c7)·command8.c(c8)다. 원문의 안쪽 `\n` 조각은 공백 하나로 잇고(oracleText 공통
// 규칙), 이름 뒤 조사는 받침으로 고른다. 상품이 있는 품목은 문구 대신 표(logTable)로 그린다.

const ACTOR = { characterId: 'c2', name: '무한도사' }

describe('describeShopEvent 품목(shop:list)', () => {
  it('c7:153·156 상품이 있으면 문구 없이 표의 제목과 이름·값 줄로 싣는다', () => {
    const event: ShopListEvent = {
      type: 'shop:list',
      items: [
        { name: 'long sword', price: 120, kind: null },
        { name: '단검', price: 30, kind: null },
      ],
    }

    expect(describeShopEvent(event)).toBeNull()
    const { title, rows } = shopTable(event, null)
    expect(title).toBe('상품들')
    expect(rows.map(({ name, price }) => [name, price])).toEqual([
      ['long sword', '120냥'],
      ['단검', '30냥'],
    ])
  })

  it('원문의 30칸을 넘는 이름도 자르지 않고 그대로 싣는다(원문 %-30s)', () => {
    const name = '가'.repeat(16)
    const event: ShopListEvent = { type: 'shop:list', items: [{ name, price: 1, kind: null }] }

    expect(describeShopEvent(event)).toBeNull()
    expect(shopTable(event, null).rows[0]?.name).toBe(name)
  })

  it('재고가 비면 머리 한 줄만 보인다', () => {
    expect(describeShopEvent({ type: 'shop:list', items: [] })).toBe('상품들:')
  })
})

describe('describeShopEvent 본인 결과(shop:result)', () => {
  const cases: readonly (readonly [string, ServerEvent, string])[] = [
    // c7:218 — 원문에 마침표가 없다
    [
      'buy',
      { type: 'shop:result', action: 'buy', item: '단검', amount: 30 },
      '당신은 단검을 샀습니다',
    ],
    // c7:280
    [
      'sell',
      { type: 'shop:result', action: 'sell', item: '단검', amount: 40 },
      '제가 단검을 사죠. 전당포주인이 당신에게 40냥을 줍니다.',
    ],
    // c7:274 — lucky면 두 배 줄이 사이에 들어간다(amount는 이미 두 배)
    [
      'sell(lucky)',
      { type: 'shop:result', action: 'sell', item: '단검', amount: 80, lucky: true },
      '제가 단검을 사죠. 오늘은 기분이 좋으니 두배로 드리죠. 전당포주인이 당신에게 80냥을 줍니다.',
    ],
    // c7:321 — 원문의 두 칸 공백을 그대로 둔다
    [
      'value(pawn)',
      {
        type: 'shop:result',
        action: 'value',
        item: '단검',
        amount: 40,
        valueKind: 'pawn',
        objectId: 'obj-1',
      },
      '상점주인이 "단검이라면 40냥  정도는 드릴 수  있어요."라고 말합니다.',
    ],
    // c7:326-328
    [
      'value(repair)',
      {
        type: 'shop:result',
        action: 'value',
        item: '단검',
        amount: 20,
        valueKind: 'repair',
        objectId: 'obj-1',
      },
      '상점주인이 "단검을 수리하는데 20냥이 듭니다."라고 말합니다.',
    ],
    // c8:256 건넴 → :296-297 완료
    [
      'repair',
      { type: 'shop:result', action: 'repair', item: '단검', amount: 20 },
      '당신은 수리점 주인에게 수리비 20냥을 건네주었습니다. 수리점 주인이 당신에게 단검을 되돌려 줍니다. 그것은 거의 새것처럼 보입니다.',
    ],
    // c8:256 건넴 → :278 하향 → :296-297 완료
    [
      'repair(downgraded)',
      { type: 'shop:result', action: 'repair', item: '단검', amount: 20, downgraded: true },
      '당신은 수리점 주인에게 수리비 20냥을 건네주었습니다. 수리점 주인이 "수리가 다되었네."라고 말합니다. 수리점 주인이 당신에게 단검을 되돌려 줍니다. 그것은 거의 새것처럼 보입니다.',
    ],
    // c8:256 건넴 → :265 파손 → :268 환불
    [
      'repair(broken)',
      { type: 'shop:result', action: 'repair', item: '단검', amount: 20, broken: true },
      '당신은 수리점 주인에게 수리비 20냥을 건네주었습니다. 수리점 주인이 "이런~~! 수리를 하다 부러뜨렸네. 미안하네"라고 말합니다. 수리점주인이 당신에게 돈을 돌려주었습니다.',
    ],
    // false 플래그는 없는 것과 같다
    [
      'repair(broken:false, downgraded:false)',
      {
        type: 'shop:result',
        action: 'repair',
        item: '단검',
        amount: 20,
        broken: false,
        downgraded: false,
      },
      '당신은 수리점 주인에게 수리비 20냥을 건네주었습니다. 수리점 주인이 당신에게 단검을 되돌려 줍니다. 그것은 거의 새것처럼 보입니다.',
    ],
    [
      'sell(lucky:false)',
      { type: 'shop:result', action: 'sell', item: '단검', amount: 40, lucky: false },
      '제가 단검을 사죠. 전당포주인이 당신에게 40냥을 줍니다.',
    ],
  ]

  it.each(cases)('%s', (_label, event, expected) => {
    expect(describeShopEvent(event)).toBe(expected)
  })
})

describe('describeShopEvent 관찰(shop:observed)', () => {
  const cases: readonly (readonly [string, ServerEvent, string])[] = [
    // c7:219-220
    [
      'buy',
      { type: 'shop:observed', action: 'buy', actor: ACTOR, item: '단검' },
      '무한도사가 단검을 샀습니다.',
    ],
    // c7:281-282
    [
      'sell',
      { type: 'shop:observed', action: 'sell', actor: ACTOR, item: '단검' },
      '무한도사가 전당포주인에게 단검을 팝니다.',
    ],
    // c7:330-331
    [
      'value',
      { type: 'shop:observed', action: 'value', actor: ACTOR, item: '단검' },
      '무한도사가 단검의 가치를 알아봅니다.',
    ],
    // c8:259-260 — 원문이 `를`로 고정한 조사도 이름에 맞춘다
    [
      'repair(handover)',
      { type: 'shop:observed', action: 'repair', actor: ACTOR, item: '단검', phase: 'handover' },
      '무한도사가 수리를 위해 수리점 주인에게 단검을 건네주었습니다.',
    ],
    // c8:266
    [
      'repair(broken)',
      { type: 'shop:observed', action: 'repair', actor: ACTOR, item: '단검', phase: 'broken' },
      '이런 주인이 실수를 했습니다.',
    ],
  ]

  it.each(cases)('%s', (_label, event, expected) => {
    expect(describeShopEvent(event)).toBe(expected)
  })
})

describe('describeShopEvent 그 밖의 이벤트', () => {
  it('상점 이벤트가 아니면 undefined를 돌려준다', () => {
    expect(describeShopEvent({ type: 'world:stealthFailed' })).toBeUndefined()
  })
})

describe('describeEvent 상점 위임', () => {
  it.each<ServerEvent>([
    { type: 'shop:result', action: 'buy', item: '단검', amount: 30 },
    { type: 'shop:observed', action: 'buy', actor: ACTOR, item: '단검' },
    { type: 'shop:list', items: [] },
    { type: 'shop:list', items: [{ name: '단검', price: 30, kind: null }] },
  ])('$type은 describeShopEvent 문구로 그린다', (event) => {
    expect(describeEvent(event)).toBe(describeShopEvent(event))
  })
})
