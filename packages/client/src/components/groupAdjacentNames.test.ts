import { describe, expect, it } from 'vitest'
import { formatNameGroup, groupAdjacentNames } from './groupAdjacentNames'

describe('groupAdjacentNames', () => {
  it('빈 배열이면 빈 배열을 돌려준다', () => {
    expect(groupAdjacentNames([])).toEqual([])
  })

  it('이름 하나는 count 1 묶음 하나다', () => {
    expect(groupAdjacentNames(['단검'])).toEqual([{ name: '단검', count: 1 }])
  })

  it('이웃한 같은 이름을 묶는다', () => {
    expect(groupAdjacentNames(['단검', '단검', '방패'])).toEqual([
      { name: '단검', count: 2 },
      { name: '방패', count: 1 },
    ])
  })

  it('떨어져 있는 같은 이름은 별도 묶음으로 남긴다', () => {
    expect(groupAdjacentNames(['단검', '방패', '단검'])).toEqual([
      { name: '단검', count: 1 },
      { name: '방패', count: 1 },
      { name: '단검', count: 1 },
    ])
  })

  it('입력 배열을 바꾸지 않는다', () => {
    const names = ['단검', '단검', '방패']
    groupAdjacentNames(names)
    expect(names).toEqual(['단검', '단검', '방패'])
  })
})

describe('formatNameGroup', () => {
  it('count 1이면 이름만 쓴다', () => {
    expect(formatNameGroup({ name: '단검', count: 1 })).toBe('단검')
  })

  it('count 2 이상이면 `<이름> N개`로 쓴다', () => {
    expect(formatNameGroup({ name: '단검', count: 2 })).toBe('단검 2개')
    expect(formatNameGroup({ name: '단검', count: 3 })).toBe('단검 3개')
  })
})
