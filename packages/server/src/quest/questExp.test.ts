import { describe, expect, it } from 'vitest'
import { QUEST_EXP } from './questExp.js'

/** 원본 `quest_exp[]`(global.c:110-127)의 1~20번 값 — 구현과 따로 옮겨 적어 대조한다. */
const ORACLE_FIRST_TWENTY = [
  120, 500, 1000, 1000, 5000, 8000, 10000, 20000, 50000, 80000, 100000, 200000, 500000, 800000,
  2500, 2500, 2500, 5, 5, 5,
]

describe('QUEST_EXP', () => {
  it('임무 128개의 경험치를 담는다', () => {
    expect(QUEST_EXP).toHaveLength(128)
  })

  it('1~20번은 원본 값과 같다', () => {
    expect(QUEST_EXP.slice(0, 20)).toEqual(ORACLE_FIRST_TWENTY)
  })

  it('21~128번은 모두 125다', () => {
    expect(QUEST_EXP.slice(20)).toEqual(Array.from({ length: 108 }, () => 125))
  })
})
