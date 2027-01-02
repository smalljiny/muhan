import { describe, it, expect } from 'vitest'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { pairObject } from '../items/objectPairing.js'
import { itemKind, judgeAppraise } from './appraise.js'

/**
 * 품목 표의 종류 — 물건 type으로 정한다(shop-item-kinds 스펙 §3.1). 산 물건을 감정했을 때와 같은 종류여야 하고,
 * 감정이 `모르겠음`으로 적는 13과 아무것도 적지 않는 10·14, 표에 없는 수는 알려 줄 것이 없어 null이다.
 */

const KINDS = [
  [0, 'sharp'],
  [1, 'thrust'],
  [2, 'blunt'],
  [3, 'pole'],
  [4, 'missile'],
  [5, 'armor'],
  [6, 'potion'],
  [7, 'scroll'],
  [8, 'wand'],
  [9, 'container'],
  [10, null],
  [11, 'key'],
  [12, 'light'],
  [13, null],
  [14, null],
  [-1, null],
  [15, null],
  [100, null],
] as const

/** 같은 type의 물건을 감정한 결과에서 읽은 종류. */
function appraisedKind(type: number): string | null {
  const { weaponClass, category } = judgeAppraise(pairObject(makeObjectInstance({ type })))
  if (weaponClass !== null) return weaponClass
  return category === 'misc' || category === 'none' ? null : category
}

describe('itemKind', () => {
  it.each(KINDS)('type %i의 종류는 %s다', (type, kind) => {
    expect(itemKind(type)).toBe(kind)
  })

  it.each(KINDS)('type %i의 종류가 감정 결과와 같다', (type) => {
    expect(itemKind(type)).toBe(appraisedKind(type))
  })
})
