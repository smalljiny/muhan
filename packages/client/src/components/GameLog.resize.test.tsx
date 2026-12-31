import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { LoggedEvent } from '../transport/wsClient'
import { GameLog } from './GameLog'

// 로그 칸의 크기가 바뀔 때 바닥을 지키는지 본다. jsdom에는 레이아웃과 ResizeObserver가 없어 둘을 흉내 낸다.

const layout = { scrollHeight: 1000, clientHeight: 400, scrollTop: 0 }
let notifyResize: () => void
const disconnect = vi.fn()

class FakeResizeObserver {
  constructor(callback: () => void) {
    notifyResize = callback
  }
  observe(): void {}
  unobserve(): void {}
  disconnect = disconnect
}

function farewell(seq: number): LoggedEvent {
  return { seq, event: { type: 'session:farewell' } }
}

beforeEach(() => {
  Object.assign(layout, { scrollHeight: 1000, clientHeight: 400, scrollTop: 0 })
  notifyResize = () => {
    throw new Error('크기 관찰을 시작하지 않았다')
  }
  vi.stubGlobal('ResizeObserver', FakeResizeObserver)
  vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(() => layout.scrollHeight)
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(() => layout.clientHeight)
  vi.spyOn(Element.prototype, 'scrollTop', 'get').mockImplementation(() => layout.scrollTop)
  // 브라우저처럼 끝을 넘는 값은 끝으로 맞춘다.
  vi.spyOn(Element.prototype, 'scrollTop', 'set').mockImplementation((value) => {
    layout.scrollTop = Math.min(value, layout.scrollHeight - layout.clientHeight)
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  disconnect.mockClear()
})

function scrollTo(scrollTop: number): void {
  layout.scrollTop = scrollTop
  fireEvent.scroll(screen.getByRole('log', { name: '기록' }))
}

function resizeTo(size: Partial<typeof layout>): void {
  Object.assign(layout, size)
  act(() => notifyResize())
}

describe('GameLog 크기 변화', () => {
  it('바닥에 있으면 칸이 낮아져도 바닥에 남는다', () => {
    render(<GameLog events={[farewell(1)]} />)
    expect(layout.scrollTop).toBe(600)

    resizeTo({ clientHeight: 300 })

    expect(layout.scrollTop).toBe(700)
  })

  it('위로 올려 읽는 중이면 자리를 지킨다', () => {
    render(<GameLog events={[farewell(1)]} />)
    scrollTo(559)

    resizeTo({ clientHeight: 300 })

    expect(layout.scrollTop).toBe(559)
  })

  it('줄이 접혀 내용이 길어져도 바닥에 남는다', () => {
    render(<GameLog events={[farewell(1)]} />)

    resizeTo({ scrollHeight: 1200 })

    expect(layout.scrollTop).toBe(800)
  })

  it('새 줄 없이 다시 그린 뒤에 칸이 낮아져도 바닥에 남는다', () => {
    const { rerender } = render(<GameLog events={[farewell(1)]} />)

    // 펼친 추가 입력처럼 옆 칸이 같은 커밋에서 자리를 차지한 경우다.
    layout.clientHeight = 300
    rerender(<GameLog events={[farewell(1)]} />)
    act(() => notifyResize())

    expect(layout.scrollTop).toBe(700)
  })

  it('칸이 좁아져 내용이 길어진 것을 알기 전에 다시 그려도 바닥에 남는다', () => {
    const events = [farewell(1)]
    const { rerender } = render(<GameLog events={events} />)

    layout.scrollHeight = 1400
    rerender(<GameLog events={events} />)
    act(() => notifyResize())

    expect(layout.scrollTop).toBe(1000)
  })

  it('내용이 잠깐 짧아져 브라우저가 위치를 끌어내렸어도 바닥에 남는다', () => {
    render(<GameLog events={[farewell(1)]} />)

    // scroll 이벤트는 다음 프레임에 오므로 크기 알림이 먼저다.
    layout.scrollTop = 450
    resizeTo({ clientHeight: 300 })

    expect(layout.scrollTop).toBe(700)
  })

  it('칸이 낮아진 것을 알기 전에 새 줄이 붙어도 바닥에 남는다', () => {
    const { rerender } = render(<GameLog events={[farewell(1)]} />)

    layout.clientHeight = 300
    rerender(<GameLog events={[farewell(1), farewell(2)]} />)

    expect(layout.scrollTop).toBe(700)
  })

  it('앞줄이 빠져 내용만 줄었을 때는 움직이지 않는다', () => {
    const { rerender } = render(<GameLog events={[farewell(1), farewell(2)]} />)
    scrollTo(580)
    // 줄이 빠지는 커밋에서 내용이 10px 줄어든다.
    vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(() =>
      screen.getAllByRole('listitem').length === 2 ? 1000 : 990,
    )

    rerender(<GameLog events={[farewell(2)]} />)
    act(() => notifyResize())

    expect(layout.scrollTop).toBe(580)
  })

  it('사라질 때 관찰을 끝낸다', () => {
    const { unmount } = render(<GameLog events={[]} />)

    unmount()

    expect(disconnect).toHaveBeenCalled()
  })

  it('ResizeObserver가 없는 환경에서도 그린다', () => {
    vi.stubGlobal('ResizeObserver', undefined)

    render(<GameLog events={[farewell(1)]} />)

    expect(screen.getByRole('log', { name: '기록' })).toBeInTheDocument()
  })
})
