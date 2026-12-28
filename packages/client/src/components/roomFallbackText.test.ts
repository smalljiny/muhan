import { describe, expect, it } from 'vitest'

import { placeText } from './roomFallbackText'

describe('placeText', () => {
  it.each([
    [null, '안 가 본 곳'],
    ['', '이름 없는 곳'],
    ['   ', '이름 없는 곳'],
    ['본관 2층     ', '본관 2층'],
    [' 유령의 집 동쪽 길', '유령의 집 동쪽 길'],
    ['K.E.Y 창고', 'K.E.Y 창고'],
  ])('%j은 `%s`로 적는다', (place, expected) => {
    expect(placeText(place)).toBe(expected)
  })
})
