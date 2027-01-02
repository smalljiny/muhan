import { describe, expect, it } from 'vitest'

import { levelTitle, titleSteps } from './characterLabels.js'

describe('칭호의 단계', () => {
  it('단계마다 시작하는 레벨이 있다', () => {
    expect(titleSteps(4)).toEqual([
      { title: '백정', level: 1 },
      { title: '칼잡이', level: 13 },
      { title: '무인', level: 25 },
      { title: '용병', level: 37 },
      { title: '검객', level: 49 },
      { title: '검성', level: 61 },
      { title: '검황', level: 73 },
      { title: '무림파천', level: 85 },
    ])
  })

  it.each([1, 2, 3, 4, 5, 6, 7, 8])('직업 %i의 단계는 레벨로 구한 칭호와 맞는다', (code) => {
    const steps = titleSteps(code)

    expect(steps).toHaveLength(8)
    steps.forEach(({ title, level }, stage) => {
      expect(levelTitle(code, level)).toBe(title)
      if (stage > 0) expect(levelTitle(code, level - 1)).toBe(steps[stage - 1]!.title)
    })
  })

  it('없는 직업이면 비어 있다', () => {
    expect(titleSteps(13)).toEqual([])
  })
})
