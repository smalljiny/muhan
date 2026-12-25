import { describe, expect, it } from 'vitest'
import { makeObjectTemplate, makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { merchantStock, merchantStockSlots } from './merchantStock.js'

/**
 * 몬스터 판매 항목 해석 — 원본 `purchase`·`selection`(command10.c:526-536·:621-632)의 dedupe 루프를
 * "0 초과·첫 등장 순서·중복 제거"로 옮긴다(스펙 §3.1, D2). 템플릿 해석 실패 칸은 `null`(매진)이다(P8).
 */
describe('merchantStockSlots', () => {
  it('빈 배열이면 빈 목록이다', () => {
    expect(merchantStockSlots([])).toEqual([])
  })

  it('전부 0이면 빈 목록이다', () => {
    expect(merchantStockSlots([0, 0, 0, 0, 0, 0, 0, 0, 0, 0])).toEqual([])
  })

  it('앞부터 채워진 목록은 그대로 모은다', () => {
    expect(merchantStockSlots([611, 612, 613, 0, 0, 0, 0, 0, 0, 0])).toEqual([611, 612, 613])
  })

  it('중복은 처음 나온 순서만 남긴다', () => {
    expect(merchantStockSlots([5, 7, 5, 9, 7])).toEqual([5, 7, 9])
  })

  it('0 사이에 낀 값도 순서대로 모은다', () => {
    expect(merchantStockSlots([0, 3, 0, 0, 4, 0])).toEqual([3, 4])
  })

  it('음수는 0 초과가 아니라 뺀다', () => {
    expect(merchantStockSlots([-1, 2])).toEqual([2])
  })
})

describe('merchantStock', () => {
  const dagger = makeObjectTemplate({ objnum: 10, name: '단검', value: 5 })
  const potion = makeObjectTemplate({ objnum: 20, name: '회복약', value: 100 })
  const templates = makeTemplateIndex([dagger, potion])

  it('각 슬롯을 템플릿으로 해석해 슬롯 순서대로 싣는다', () => {
    expect(merchantStock([20, 10, 0], templates)).toEqual([potion, dagger])
  })

  it('해석에 실패한 칸은 null이다(매진, 원본 load_obj < 0)', () => {
    expect(merchantStock([10, 999, 20], templates)).toEqual([dagger, null, potion])
  })

  it('중복·0을 뺀 뒤 해석한다', () => {
    expect(merchantStock([0, 10, 10, 0, 999, 999], templates)).toEqual([dagger, null])
  })

  it('판매 항목이 없으면 빈 배열이다', () => {
    expect(merchantStock([], templates)).toEqual([])
    expect(merchantStock([0, 0], templates)).toEqual([])
  })
})
