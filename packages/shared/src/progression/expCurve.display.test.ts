import { describe, it, expect } from 'vitest'
import { neededExp, neededExpForDisplay } from './expCurve.js'

// 원본 health·info 식(command4.c:80-83·246-249):
//   level < 128 ? needed_exp[level-1] : needed_exp[126] + (level-127)*5000000
// SUT와 독립적인 하드 리터럴로 기대값을 고정한다.
describe('neededExpForDisplay — 건강·정보 화면용 경험치 목표', () => {
  it('L1 → 128 (needed_exp[0])', () => {
    expect(neededExpForDisplay(1)).toBe(128)
  })

  it('L127 → 100000000 (needed_exp[126], 배열 룩업 마지막 칸)', () => {
    expect(neededExpForDisplay(127)).toBe(100000000)
  })

  it('L128 → 105000000 (선형 식: 100000000 + 1*5000000)', () => {
    expect(neededExpForDisplay(128)).toBe(105000000)
  })

  it('L129 → 110000000 (선형 식: 100000000 + 2*5000000)', () => {
    expect(neededExpForDisplay(129)).toBe(110000000)
  })

  it('L200 → 465000000 (선형 식: 100000000 + 73*5000000)', () => {
    expect(neededExpForDisplay(200)).toBe(465000000)
  })

  it('level < 1은 neededExp와 같이 needed_exp[0](128)으로 방어한다', () => {
    expect(neededExpForDisplay(0)).toBe(128)
    expect(neededExpForDisplay(-5)).toBe(128)
    expect(neededExpForDisplay(0)).toBe(neededExp(0))
  })
})

describe('neededExpForDisplay와 neededExp(수련)의 차이', () => {
  it('L128에서만 다르다 (105000000 대 190000000)', () => {
    expect(neededExpForDisplay(128)).toBe(105000000)
    expect(neededExp(128)).toBe(190000000)
    expect(neededExpForDisplay(128)).not.toBe(neededExp(128))
  })

  it.each([1, 127, 129, 200])('L%i에서는 neededExp와 같다', (level) => {
    expect(neededExpForDisplay(level)).toBe(neededExp(level))
  })
})
