import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { SERVER_EVENT_SAMPLES } from '../test/serverEventSamples.testutil'
import type { LoggedEvent } from '../transport/wsClient'
import { GameLog } from './GameLog'

// 로그 안의 안내의 자리와 닫을 때의 스크롤(web-client-first-steps 스펙 §3.2). 실제 배치는 e2e/firstSteps.spec.ts가 본다.
// jsdom에는 레이아웃이 없어 흉내 낸다. 안내도 항목 하나의 높이다.

const LINE_HEIGHT = 20
const CLIENT_HEIGHT = 400
/** 처음 있는 줄의 수. 안내까지 넣은 내용의 높이는 820px이다. */
const INITIAL = 40
let position = 0

const gameLog = () => screen.getByRole('log', { name: '기록' })
const bottom = () =>
  Math.max(0, document.querySelectorAll('[role="log"] li').length * LINE_HEIGHT - CLIENT_HEIGHT)

beforeEach(() => {
  position = 0
  vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(
    () => bottom() + CLIENT_HEIGHT,
  )
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(CLIENT_HEIGHT)
  // 브라우저처럼 끝을 넘는 위치는 끝으로 맞춘다. 내용이 줄었을 때도 같다.
  vi.spyOn(Element.prototype, 'scrollTop', 'get').mockImplementation(() =>
    Math.min(position, bottom()),
  )
  vi.spyOn(Element.prototype, 'scrollTop', 'set').mockImplementation((value) => {
    position = Math.min(value, bottom())
  })
})

afterEach(() => {
  vi.restoreAllMocks()
})

function lines(count: number): LoggedEvent[] {
  return Array.from({ length: count }, (_, seq) => ({
    seq,
    event: SERVER_EVENT_SAMPLES['mail:waiting'],
  }))
}

function scrollTo(top: number): void {
  position = top
  fireEvent.scroll(gameLog())
}

const shown = (dismiss = vi.fn()) => ({ dismissed: false, dismiss })
const steps = () => screen.queryByRole('region', { name: '처음 오셨나요?' })
const dismissButton = () => screen.getByRole('button', { name: '다시 보지 않기' })
const items = () => within(gameLog()).getAllByRole('listitem')

describe('GameLog 안내의 자리', () => {
  it.each([0, INITIAL])('기록이 %i줄이면 그 앞의 첫 항목이다', (count) => {
    render(<GameLog events={lines(count)} firstSteps={shown()} />)

    expect(items()).toHaveLength(count + 1)
    expect(items()[0]).toContainElement(steps())
  })

  it('닫았거나 상태를 받지 않으면 없다', () => {
    const { rerender } = render(<GameLog events={lines(1)} />)
    expect(steps()).toBeNull()

    rerender(<GameLog events={lines(1)} firstSteps={{ dismissed: true, dismiss: vi.fn() }} />)
    expect(steps()).toBeNull()
  })

  it('`전체` 탭에만 있다', () => {
    render(<GameLog events={lines(1)} firstSteps={shown()} />)

    for (const name of ['대화', '전투']) {
      fireEvent.click(screen.getByRole('button', { name }))
      expect(steps()).toBeNull()
    }
    fireEvent.click(screen.getByRole('button', { name: '전체' }))
    expect(steps()).toBeInTheDocument()
  })

  it('새 글의 수에 들지 않는다', () => {
    const firstSteps = shown()
    const { rerender } = render(<GameLog events={lines(INITIAL)} firstSteps={firstSteps} />)
    scrollTo(0)
    expect(screen.queryByRole('button', { name: /맨 아래로/ })).toBeNull()

    rerender(<GameLog events={lines(INITIAL + 1)} firstSteps={firstSteps} />)

    expect(screen.getByRole('button', { name: /맨 아래로/ })).toHaveTextContent('새 글 1개')
  })
})

describe('GameLog 안내 닫기', () => {
  /** 누르면 닫힌 로그로 다시 그린다. */
  function renderDismissable() {
    const events = lines(INITIAL)
    const dismiss = vi.fn(() =>
      view.rerender(<GameLog events={events} firstSteps={{ dismissed: true, dismiss }} />),
    )
    const view = render(<GameLog events={events} firstSteps={shown(dismiss)} />)
    return { dismiss }
  }

  it.each([
    ['올려 읽던 중이면 맨 위로 간다', 15, () => 0],
    ['바닥을 따라가던 중이면 바닥에 남는다', 420, bottom],
    ['바닥에서 40px까지는 따라가던 중이다', 380, () => 380],
    ['바닥에서 41px부터는 올려 읽던 중이다', 379, () => 0],
  ])('%s', (_name, top, expected) => {
    const { dismiss } = renderDismissable()
    scrollTo(top)

    fireEvent.click(dismissButton())

    expect(dismiss).toHaveBeenCalledOnce()
    expect(steps()).toBeNull()
    expect(gameLog().scrollTop).toBe(expected())
  })

  it('초점이 자리를 움직이지 않고 스크롤 칸으로 간다', () => {
    renderDismissable()
    const focus = vi.spyOn(gameLog(), 'focus')

    fireEvent.click(dismissButton())

    expect(gameLog()).toHaveFocus()
    expect(focus).toHaveBeenCalledExactlyOnceWith({ preventScroll: true })
  })
})
