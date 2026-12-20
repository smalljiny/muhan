import { describe, expect, it } from 'vitest'
import { DC_TABLE, globalChatCost } from './globalChatCost.js'

/**
 * 잡담·환호 비용 곡선(스펙 §1.1.1 잡담·환호 5·6, D3) — 원본 `broadsend`·`broadsend2`(command4.c:501-504·535-541)의
 * `dc_table`과 무적·초인 가중을 고정한다. SUB_DM 면제는 호출자 몫이라 함수는 값만 돌려준다.
 */

const cost = (secondsSinceLast: number, classId = 0, level = 20) =>
  globalChatCost({ secondsSinceLast, level, classId })

describe('globalChatCost', () => {
  it('DC_TABLE은 원문 dc_table[31]과 같다(c4:501-504)', () => {
    expect(DC_TABLE).toHaveLength(31)
    expect(DC_TABLE).toEqual([
      60, 57, 54, 51, 48, 45, 42, 40, 38, 36, 34, 32, 30, 28, 26, 24, 22, 20, 18, 16, 14, 12, 10, 8,
      7, 6, 5, 4, 3, 2, 2,
    ])
  })

  it('class 0 기준 t = 0 → 60, 29 → 2, 30 → 2', () => {
    expect(cost(0)).toBe(60)
    expect(cost(29)).toBe(2)
    expect(cost(30)).toBe(2)
  })

  it('t가 범위(0~30) 밖이면 2다 — 31·음수', () => {
    expect(cost(31)).toBe(2)
    expect(cost(-1)).toBe(2)
  })

  it('t = 10은 34다', () => {
    expect(cost(10)).toBe(34)
  })

  it('무적(class 9)·level 60·t 0 → 60 + 60 = 120', () => {
    expect(cost(0, 9, 60)).toBe(120)
  })

  it('운영진(class 10)·level 30·t 10 → 34 + 17 = 51 (정수 나눗셈)', () => {
    expect(cost(10, 10, 30)).toBe(51)
  })

  it('class 8은 가중이 없다', () => {
    expect(cost(0, 8, 60)).toBe(60)
  })

  it('class 11(SUB_DM)은 가중이 없고 값만 돌려준다 — 면제는 호출자 몫', () => {
    expect(cost(0, 11, 60)).toBe(60)
  })
})
