import { renderHook } from '@testing-library/react'
import { useLayoutEffect } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { stubVisualViewport } from '../test/visualViewport.testutil'
import { useVisibleViewport, visibleViewportOf } from './useVisibleViewport'

const LAYOUT_HEIGHT = 844
const KEYBOARD = { height: 450, offsetTop: 120 }
const FITTED = { top: 120, height: 450 }

afterEach(() => {
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

/** 초점을 가진 요소를 하나 둔다. */
function focusOn(tag: 'input' | 'textarea' | 'button', type?: string): HTMLElement {
  const element = document.createElement(tag)
  if (type !== undefined) element.setAttribute('type', type)
  document.body.append(element)
  element.focus()
  expect(element).toHaveFocus()
  return element
}

describe('visibleViewportOf', () => {
  const area = (values: object = {}) => ({ width: 390, ...KEYBOARD, scale: 1, ...values })

  it.each([
    ['119px 작으면 맞추지 않는다', 725, null],
    ['120px 작으면 맞춘다', 724, { top: 120, height: 724 }],
  ])('레이아웃보다 %s', (_name, height, fit) => {
    expect(visibleViewportOf(area({ height }), LAYOUT_HEIGHT, true).fit).toEqual(fit)
  })

  it('글자를 칠 수 있는 요소에 초점이 없으면 맞추지 않는다', () => {
    expect(visibleViewportOf(area(), LAYOUT_HEIGHT, false).fit).toBeNull()
  })

  it.each([
    [0.98, null],
    [0.99, FITTED],
    [1.01, FITTED],
    [1.02, null],
  ])('배율이 %d이면 %o', (scale, fit) => {
    expect(visibleViewportOf(area({ scale }), LAYOUT_HEIGHT, true).fit).toEqual(fit)
  })

  it('레이아웃의 높이가 함께 줄었으면 맞추지 않는다', () => {
    expect(visibleViewportOf(area({ offsetTop: 0 }), KEYBOARD.height, true).fit).toBeNull()
  })

  it('높이가 돌아왔으면 offsetTop이 남아 있어도 맞추지 않는다', () => {
    expect(visibleViewportOf(area({ height: LAYOUT_HEIGHT }), LAYOUT_HEIGHT, true).fit).toBeNull()
  })

  it('visualViewport가 없으면 맞추지 않는다', () => {
    expect(visibleViewportOf(null, LAYOUT_HEIGHT, true).fit).toBeNull()
  })

  it.each([
    ['초점과 레이아웃의 높이와 무관하게 보이는 그대로다', {}, { width: 390, height: 450 }],
    [
      '1% 안의 배율은 폭을 바꾸지 않는다',
      { width: 386.14, scale: 1.01 },
      { width: 390, height: 450 },
    ],
    ['확대 중에는 없다', { scale: 1.02 }, null],
  ])('보이는 크기: %s', (_name, values, size) => {
    expect(visibleViewportOf(area(values), LAYOUT_HEIGHT, false).size).toEqual(size)
    expect(visibleViewportOf(area(values), KEYBOARD.height, true).size).toEqual(size)
  })

  it('visualViewport가 없으면 보이는 크기도 없다', () => {
    expect(visibleViewportOf(null, LAYOUT_HEIGHT, true).size).toBeNull()
  })
})

describe('useVisibleViewport', () => {
  it('보이는 높이가 줄면 맞추고, scroll로 자리를 따라가며, 돌아오면 그만둔다', () => {
    const viewport = stubVisualViewport(LAYOUT_HEIGHT)
    focusOn('input')
    const { result } = renderHook(() => useVisibleViewport(true))
    expect(result.current.fit).toBeNull()

    viewport.change(KEYBOARD)
    expect(result.current.fit).toEqual(FITTED)
    viewport.change({ offsetTop: 80 }, 'scroll')
    expect(result.current.fit).toEqual({ top: 80, height: 450 })
    viewport.change({ height: 400 })
    expect(result.current.fit).toEqual({ top: 80, height: 400 })
    viewport.change({ height: LAYOUT_HEIGHT })
    expect(result.current.fit).toBeNull()
  })

  it.each([
    ['input', undefined, true],
    ['input', 'text', true],
    ['textarea', undefined, true],
    ['input', 'checkbox', false],
    ['input', 'radio', false],
    ['button', undefined, false],
  ] as const)('%s(type=%s)에 초점이 있을 때 맞추는지: %s', (tag, type, fitted) => {
    const viewport = stubVisualViewport(LAYOUT_HEIGHT)
    focusOn(tag, type)
    const { result } = renderHook(() => useVisibleViewport(true))

    viewport.change(KEYBOARD)
    expect(result.current.fit).toEqual(fitted ? FITTED : null)
  })

  it('이미 줄어든 채로 시작해도 맞춘다', () => {
    const viewport = stubVisualViewport(LAYOUT_HEIGHT)
    viewport.change(KEYBOARD)
    focusOn('input')

    expect(renderHook(() => useVisibleViewport(true)).result.current.fit).toEqual(FITTED)
  })

  it('처음 그린 뒤 구독하기 전에 바뀐 높이도 맞춘다', () => {
    stubVisualViewport(LAYOUT_HEIGHT)
    focusOn('input')
    const { result } = renderHook(() => {
      // 아직 듣는 것이 없어 값만 바꾼다. 여기서 act를 부르면 바깥 act가 끊긴다.
      useLayoutEffect(() => void Object.assign(window.visualViewport!, KEYBOARD), [])
      return useVisibleViewport(true)
    })

    expect(result.current.fit).toEqual(FITTED)
  })

  it('맞출 것이 없어도 보이는 크기를 따라간다', () => {
    const viewport = stubVisualViewport(LAYOUT_HEIGHT)
    const { result } = renderHook(() => useVisibleViewport(true))
    expect(result.current.size).toEqual({ width: 390, height: LAYOUT_HEIGHT })

    viewport.change(KEYBOARD)
    expect(result.current).toEqual({ fit: null, size: { width: 390, height: 450 } })
    viewport.change({ width: 844 })
    expect(result.current.size).toEqual({ width: 844, height: 450 })
    viewport.change({ scale: 2 })
    expect(result.current.size).toBeNull()
  })

  it('초점이 바뀐 것만으로는 다시 재지 않는다', () => {
    const viewport = stubVisualViewport(LAYOUT_HEIGHT)
    const input = focusOn('input')
    const { result, rerender } = renderHook(() => useVisibleViewport(true))
    viewport.change(KEYBOARD)

    input.blur()
    rerender()
    expect(result.current.fit).toEqual(FITTED)
  })

  it('값이 같으면 다시 그리지 않는다', () => {
    const viewport = stubVisualViewport(LAYOUT_HEIGHT)
    focusOn('input')
    const onRender = vi.fn()
    renderHook(() => {
      onRender()
      return useVisibleViewport(true)
    })

    viewport.change({})
    expect(onRender).toHaveBeenCalledTimes(1)
    viewport.change(KEYBOARD)
    expect(onRender).toHaveBeenCalledTimes(2)
    viewport.change({})
    viewport.change({}, 'scroll')
    expect(onRender).toHaveBeenCalledTimes(2)
  })

  it('크기를 쓰지 않으면 창의 크기가 바뀌어도 다시 그리지 않고, 쓰게 되면 바로 잰다', () => {
    const viewport = stubVisualViewport(LAYOUT_HEIGHT)
    let renders = 0
    const { result, rerender } = renderHook(
      ({ touch }) => {
        renders += 1
        return useVisibleViewport(touch)
      },
      { initialProps: { touch: false } },
    )
    const before = renders
    viewport.change({ width: 844, height: LAYOUT_HEIGHT - 10 })
    expect(renders).toBe(before)
    expect(result.current.size).toBeNull()

    rerender({ touch: true })
    expect(result.current.size).toEqual({ width: 844, height: LAYOUT_HEIGHT - 10 })
  })

  it('resize와 scroll을 듣고, 사라지면 구독을 끝낸다', () => {
    const viewport = stubVisualViewport(LAYOUT_HEIGHT)
    const { unmount } = renderHook(() => useVisibleViewport(true))
    expect(viewport.listening()).toEqual(['resize', 'scroll'])

    unmount()
    expect(viewport.listening()).toEqual([])
  })

  it('visualViewport가 없으면 맞추지 않는다', () => {
    focusOn('input')
    expect(renderHook(() => useVisibleViewport(true)).result.current.fit).toBeNull()
  })
})
