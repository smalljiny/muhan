import { describe, expect, it } from 'vitest'
import { createPlacementTokens } from './placementTokens.js'

describe('createPlacementTokens', () => {
  it('처음에는 항목이 없고, 모르는 캐릭터의 토큰은 지금 것이 아니다', () => {
    const tokens = createPlacementTokens()
    expect(tokens.size()).toBe(0)
    expect(tokens.isCurrent('n', Symbol())).toBe(false)
  })

  it('시작하면 항목이 하나 생기고 돌려준 토큰이 지금 것이다', () => {
    const tokens = createPlacementTokens()
    const token = tokens.begin('n')
    expect(tokens.size()).toBe(1)
    expect(tokens.isCurrent('n', token)).toBe(true)
  })

  it('같은 캐릭터가 다시 시작하면 다른 토큰으로 덮고 항목은 하나다', () => {
    const tokens = createPlacementTokens()
    const first = tokens.begin('n')
    const second = tokens.begin('n')
    expect(second).not.toBe(first)
    expect(tokens.isCurrent('n', first)).toBe(false)
    expect(tokens.isCurrent('n', second)).toBe(true)
    expect(tokens.size()).toBe(1)
  })

  it('제 토큰이면 지운다', () => {
    const tokens = createPlacementTokens()
    const token = tokens.begin('n')
    tokens.finish('n', token)
    expect(tokens.size()).toBe(0)
    expect(tokens.isCurrent('n', token)).toBe(false)
  })

  it('앞 토큰으로는 새 항목을 지우지 못한다', () => {
    const tokens = createPlacementTokens()
    const first = tokens.begin('n')
    const second = tokens.begin('n')
    tokens.finish('n', first)
    expect(tokens.size()).toBe(1)
    expect(tokens.isCurrent('n', second)).toBe(true)
  })

  it('지운 뒤 다시 시작해도 앞 토큰은 지금 것이 되지 않는다', () => {
    const tokens = createPlacementTokens()
    const first = tokens.begin('n')
    tokens.finish('n', first)
    const second = tokens.begin('n')
    expect(second).not.toBe(first)
    expect(tokens.isCurrent('n', first)).toBe(false)
  })

  it('캐릭터마다 따로 적고 따로 지운다', () => {
    const tokens = createPlacementTokens()
    const a = tokens.begin('a')
    const b = tokens.begin('b')
    expect(tokens.size()).toBe(2)
    expect(tokens.isCurrent('b', a)).toBe(false)
    tokens.finish('a', a)
    expect(tokens.size()).toBe(1)
    expect(tokens.isCurrent('b', b)).toBe(true)
  })

  it('표끼리 항목을 나누지 않는다', () => {
    const tokens = createPlacementTokens()
    tokens.begin('n')
    expect(createPlacementTokens().size()).toBe(0)
  })
})
