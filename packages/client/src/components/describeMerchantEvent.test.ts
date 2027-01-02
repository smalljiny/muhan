import { describe, expect, it } from 'vitest'
import type { ServerEvent } from 'shared'

import { describeEvent } from './describeEvent'
import { describeMerchantEvent } from './describeMerchantEvent'

// 몬스터 상점 선택 목록·구입 결과·관찰 이벤트의 로그 문구 표(monster-shop-purchase 스펙 §3.5·§3.6). 원문 줄
// 번호는 legacy/muhan/src/command10.c(c10)다. 원문의 안쪽 `\n` 조각은 공백 하나로 잇고(oracleText 공통 규칙),
// 이름 뒤 조사는 받침으로 고른다. 선택 목록만 머리와 행을 줄바꿈으로 나눈다(shop:list 선례).

const ACTOR = { characterId: 'c2', name: '무한도사' }

describe('describeMerchantEvent 선택(merchant:list)', () => {
  it('머리 `{M}의 물건들:` 뒤에 행 `{n}) {이름 22칸}    {가격}냥`을 줄바꿈으로 잇는다', () => {
    const event: ServerEvent = {
      type: 'merchant:list',
      merchant: '문주',
      items: [
        { name: 'long sword', price: 120 },
        { name: '단검', price: 30 },
      ],
    }

    expect(describeMerchantEvent(event)).toBe(
      [
        '문주의 물건들:',
        `1) ${'long sword'.padEnd(22)}    120냥`,
        // 원문 %-22s는 EUC-KR 바이트로 채운다 — 한글 한 자가 2칸이라 `단검`은 4칸을 차지한다.
        `2) 단검${' '.repeat(18)}    30냥`,
      ].join('\n'),
    )
  })

  it('매진 칸(null)은 `{n}) 매진.`으로 그리고 번호는 슬롯 순서를 그대로 센다', () => {
    const event: ServerEvent = {
      type: 'merchant:list',
      merchant: '문주',
      items: [null, { name: '단검', price: 30 }, null],
    }

    expect(describeMerchantEvent(event)).toBe(
      ['문주의 물건들:', '1) 매진.', `2) 단검${' '.repeat(18)}    30냥`, '3) 매진.'].join('\n'),
    )
  })

  it('22칸을 넘는 이름은 자르지 않고 그대로 싣는다(원문 %-22s)', () => {
    const name = '가'.repeat(12)
    const event: ServerEvent = {
      type: 'merchant:list',
      merchant: '문주',
      items: [{ name, price: 10 }],
    }

    expect(describeMerchantEvent(event)).toBe(`문주의 물건들:\n1) ${name}    10냥`)
  })

  it('목록이 비면 머리 한 줄만 보인다', () => {
    const event: ServerEvent = { type: 'merchant:list', merchant: '문주', items: [] }

    expect(describeMerchantEvent(event)).toBe('문주의 물건들:')
  })
})

describe('describeMerchantEvent 구입 결과(merchant:result)', () => {
  it('c10 건넴과 몬스터 대사를 공백 하나로 잇고 조사를 이름에 맞춘다', () => {
    const event: ServerEvent = {
      type: 'merchant:result',
      merchant: '문주',
      item: '단검',
      amount: 30,
    }

    expect(describeMerchantEvent(event)).toBe(
      '당신은 문주에게 30냥을 줍니다. 문주가 "고맙습니다. 여기 단검이 있습니다."라고 말합니다.',
    )
  })
})

describe('describeMerchantEvent 관찰(merchant:observed)', () => {
  it('행위자·몬스터·물건·금액으로 관찰 문구를 그리고 조사를 이름에 맞춘다', () => {
    const event: ServerEvent = {
      type: 'merchant:observed',
      actor: ACTOR,
      merchant: '문주',
      item: '단검',
      amount: 30,
    }

    expect(describeMerchantEvent(event)).toBe('무한도사가 문주에게 단검을 구입할 돈 30냥을 줍니다.')
  })
})

describe('describeMerchantEvent 위임', () => {
  it('몬스터 상점 이벤트가 아니면 undefined를 돌려준다', () => {
    expect(
      describeMerchantEvent({
        type: 'shop:list',
        items: [{ name: '단검', price: 30, kind: null }],
      }),
    ).toBeUndefined()
  })

  it('describeEvent가 몬스터 상점 이벤트를 describeMerchantEvent에 위임한다', () => {
    const event: ServerEvent = {
      type: 'merchant:result',
      merchant: '문주',
      item: '단검',
      amount: 30,
    }

    expect(describeEvent(event)).toBe(describeMerchantEvent(event))
  })
})
