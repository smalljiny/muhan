import { describe, expect, it } from 'vitest'
import { canTrainHere, canUseUpDmg } from './eligibility.js'

/** 수련장 여덟 종의 직업. */
const TRAINING_CLASSES = [1, 2, 3, 4, 5, 6, 7, 8]

describe('canTrainHere — 수련할 수 있는 자리', () => {
  it.each(TRAINING_CLASSES)('직업 %i은 자기 직업의 수련장에서만 수련할 수 있다', (cls) => {
    expect(TRAINING_CLASSES.filter((room) => canTrainHere(cls, room))).toEqual([cls])
  })

  it.each([9, 11, 12])('직업 %i은 어느 수련장에서나 수련할 수 있다', (cls) => {
    expect(TRAINING_CLASSES.filter((room) => canTrainHere(cls, room))).toEqual(TRAINING_CLASSES)
  })

  it('초인(10)은 어느 수련장에서도 수련할 수 없다', () => {
    expect(TRAINING_CLASSES.filter((room) => canTrainHere(10, room))).toEqual([])
  })

  it.each([1, 8, 9, 10, 11, 12])('수련장이 아니면 직업 %i도 수련할 수 없다', (cls) => {
    expect(canTrainHere(cls, null)).toBe(false)
  })
})

describe('canUseUpDmg — 무적 이상만 사용(command9.c:211)', () => {
  it.each([1, 7, 8])('직업 %i은 사용할 수 없다', (cls) => {
    expect(canUseUpDmg(cls)).toBe(false)
  })

  it.each([9, 10, 11, 12])('직업 %i은 사용할 수 있다', (cls) => {
    expect(canUseUpDmg(cls)).toBe(true)
  })
})
