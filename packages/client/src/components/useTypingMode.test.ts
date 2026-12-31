import { describe, expect, it } from 'vitest'

import { settleTyping } from './useTypingMode'

// 여닫는 동작과 초점은 App.phoneKeyboard.test.tsx가 본다.

const sizeOf = (height: number, width = 390) => ({ width, height })
const LOWEST = sizeOf(450)
/** 잰 때부터 500ms가 넘게 지난 입력 상태. */
const TYPING = { lowest: LOWEST, freshAt: null }
const NOW = 5000
const touch = { touch: true, boxOpen: false, size: LOWEST, now: NOW }

describe('settleTyping', () => {
  it('버튼 상태는 무엇이 바뀌어도 버튼 상태다', () => {
    expect(settleTyping(null, touch)).toBeNull()
    expect(settleTyping(null, { ...touch, size: sizeOf(200) })).toBeNull()
  })

  it.each([
    ['터치 배치가 아니면', { touch: false }],
    ['글쓰기 칸이 열리면', { boxOpen: true }],
  ])('%s 보이는 크기를 몰라도 끝난다', (_name, change) => {
    expect(settleTyping(TYPING, { ...touch, ...change })).toBeNull()
    expect(settleTyping(TYPING, { ...touch, ...change, size: null })).toBeNull()
  })

  it('보이는 크기를 모르면(확대 중) 재지 않고 그대로 둔다', () => {
    const unmeasured = { lowest: null, freshAt: null }
    expect(settleTyping(TYPING, { ...touch, size: null })).toBe(TYPING)
    expect(settleTyping(unmeasured, { ...touch, size: null })).toBe(unmeasured)
  })

  it('처음 잰 크기와 때를 기억한다', () => {
    const size = sizeOf(664)
    const unmeasured = { lowest: null, freshAt: null }
    expect(settleTyping(unmeasured, { ...touch, size })).toEqual({ lowest: size, freshAt: NOW })
  })

  it.each([
    ['높아져도', sizeOf(800, 844)],
    ['낮아져도', sizeOf(200, 844)],
  ])('폭이 바뀌면(회전) %s 새로 잰다', (_name, size) => {
    expect(settleTyping(TYPING, { ...touch, size })).toEqual({ lowest: size, freshAt: NOW })
  })

  it('더 낮아지면 그 크기를 기억한다', () => {
    const lower = { lowest: sizeOf(449), freshAt: null }
    expect(settleTyping(TYPING, { ...touch, size: sizeOf(449) })).toEqual(lower)
    expect(settleTyping({ ...TYPING, freshAt: NOW }, { ...touch, size: sizeOf(449) })).toEqual(
      lower,
    )
  })

  it('잰 지 499ms까지는 높아지면 끝내지 않고 새로 재고, 500ms부터는 끝난다', () => {
    const fresh = { ...TYPING, freshAt: NOW - 499 }
    const size = sizeOf(664)
    expect(settleTyping(fresh, { ...touch, size })).toEqual({ ...fresh, lowest: size })
    expect(settleTyping({ ...TYPING, freshAt: NOW - 500 }, { ...touch, size })).toBeNull()
  })

  it('가장 낮던 때보다 120px 높아지면 끝나고, 119px까지는 그대로다', () => {
    expect(settleTyping(TYPING, { ...touch, size: sizeOf(450) })).toBe(TYPING)
    expect(settleTyping(TYPING, { ...touch, size: sizeOf(569) })).toBe(TYPING)
    expect(settleTyping(TYPING, { ...touch, size: sizeOf(570) })).toBeNull()
  })
})
