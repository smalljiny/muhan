import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { LoggedEvent } from '../transport/wsClient'
import { GameLog } from './GameLog'

// 편지를 지울지 묻는 줄이 열리고 닫힐 때 로그가 움직이는 만큼(mail-delete-button 스펙 §3.3). jsdom에는 레이아웃과
// ResizeObserver가 없어 흉내 낸다. 줄을 뺀 내용은 높이 1000px이고, 줄이 열리면 그 높이만큼 길어진다.

const CONTENT = 1000
const VIEW = 400
const VIEW_TOP = 100
const BOTTOM = CONTENT - VIEW
/** 내용의 맨 위에서 잰 묻는 줄의 자리. */
const line = { top: 900, height: 60 }
let scrollTop = 0
let notifyResize: () => void

class FakeResizeObserver {
  constructor(callback: () => void) {
    notifyResize = callback
  }
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

const MAIL: LoggedEvent = {
  seq: 1,
  event: {
    type: 'mail:letters',
    letters: [{ id: 'l1', sender: '나래', sentAt: 0, lines: ['안녕'] }],
  },
}
const FAREWELL: LoggedEvent = { seq: 2, event: { type: 'session:farewell' } }

const queryLine = () => screen.queryByRole('group', { name: '편지 지우기' })
const contentHeight = () => CONTENT + (queryLine() === null ? 0 : line.height)

beforeEach(() => {
  Object.assign(line, { top: 900, height: 60 })
  scrollTop = 0
  vi.stubGlobal('ResizeObserver', FakeResizeObserver)
  vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(contentHeight)
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(VIEW)
  vi.spyOn(Element.prototype, 'scrollTop', 'get').mockImplementation(() => scrollTop)
  // 브라우저처럼 끝을 넘는 값은 끝으로 맞춘다.
  vi.spyOn(Element.prototype, 'scrollTop', 'set').mockImplementation((value) => {
    scrollTop = Math.min(value, contentHeight() - VIEW)
  })
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return this === queryLine()
      ? new DOMRect(0, VIEW_TOP + line.top - scrollTop, 300, line.height)
      : new DOMRect(0, VIEW_TOP, 300, VIEW)
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function renderAt(top: number) {
  const result = render(<GameLog events={[MAIL]} />)
  scrollTop = top
  fireEvent.scroll(screen.getByRole('log', { name: '기록' }))
  return result
}

const open = () => fireEvent.click(screen.getByRole('button', { name: '편지 지우기' }))
/** 줄이 닫히며 내용이 줄면 브라우저가 위치를 끝으로 맞춘 뒤 크기를 알린다. */
const close = () => {
  fireEvent.click(screen.getByRole('button', { name: '그만두기' }))
  scrollTop = Math.min(scrollTop, contentHeight() - VIEW)
  act(() => notifyResize())
}

describe('GameLog 편지를 지울지 묻는 줄', () => {
  it.each([
    ['바닥', BOTTOM],
    ['바닥에서 40px', BOTTOM - 40],
  ])('%s에서 열면 바닥까지 내려 계속 따라가고, 닫으면 바닥에 머문다', (_name, top) => {
    const { rerender } = renderAt(top)

    open()
    expect(scrollTop).toBe(BOTTOM + line.height)
    act(() => notifyResize())
    expect(scrollTop).toBe(BOTTOM + line.height)

    close()
    expect(scrollTop).toBe(BOTTOM)
    rerender(<GameLog events={[MAIL, FAREWELL]} />)
    expect(screen.queryByRole('button', { name: /맨 아래로$/ })).toBeNull()
  })

  it('올려 읽는 중에 줄이 다 보이면 움직이지 않는다', () => {
    line.top = 500
    renderAt(300)

    open()
    expect(scrollTop).toBe(300)
    act(() => notifyResize())
    expect(scrollTop).toBe(300)

    close()
    expect(scrollTop).toBe(300)
  })

  it('올려 읽는 중에 줄이 가려지면 가려진 만큼만 내리고, 뒤이은 크기 알림이 더 옮기지 않는다', () => {
    line.top = 950
    const { rerender } = renderAt(500)

    open()
    expect(scrollTop).toBe(610)
    // 옮긴 위치를 줄이 열리기 전 크기로 재면 바닥을 지난 것으로 보인다.
    act(() => notifyResize())
    expect(scrollTop).toBe(610)

    rerender(<GameLog events={[MAIL, FAREWELL]} />)
    expect(scrollTop).toBe(610)
    expect(screen.getByRole('button', { name: /맨 아래로$/ })).toBeInTheDocument()
  })

  it('가려진 만큼 내린 자리가 바닥 근처면 다시 따라간다', () => {
    line.top = 960
    const { rerender } = renderAt(500)

    open()
    expect(scrollTop).toBe(620)

    rerender(<GameLog events={[MAIL, FAREWELL]} />)
    expect(scrollTop).toBe(BOTTOM + line.height)
  })

  it('줄이 칸보다 높으면 줄의 위쪽이 칸 밖으로 밀려나지 않는다', () => {
    Object.assign(line, { top: 700, height: 500 })
    renderAt(300)

    open()

    expect(scrollTop).toBe(700)
  })
})
