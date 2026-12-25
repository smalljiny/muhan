import { fireEvent, render, screen, within } from '@testing-library/react'
import { StrictMode } from 'react'
import type { ServerEvent } from 'shared/protocol'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { makeEmptyRoom, makeRoom, roomEvent } from '../test/roomFixtures.testutil'
import { SERVER_EVENT_SAMPLES } from '../test/serverEventSamples.testutil'
import type { LoggedEvent } from '../transport/wsClient'
import { GameLog } from './GameLog'

// 로그 안의 안내의 자리와 닫을 때의 스크롤(docs/specs/transport-shell.md 「처음 들어온 사람의 안내」). 실제 배치는 e2e/firstSteps.spec.ts가 본다.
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

/** 항목은 위에서부터 LINE_HEIGHT씩 놓이고, 스크롤한 만큼 올라간다. */
beforeEach(() => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const index = [...document.querySelectorAll('[role="log"] li')].indexOf(this)
    if (index < 0) return new DOMRect(0, 0, 0, CLIENT_HEIGHT)
    return new DOMRect(0, index * LINE_HEIGHT - gameLog().scrollTop, 0, LINE_HEIGHT)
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
  it.each([0, INITIAL])('방이 없고 기록이 %i줄이면 그 앞의 첫 항목이다', (count) => {
    render(<GameLog events={lines(count)} firstSteps={shown()} />)

    expect(items()).toHaveLength(count + 1)
    expect(items()[0]).toContainElement(steps())
  })

  const PLAZA = roomEvent(makeRoom())
  const ALLEY = roomEvent(makeEmptyRoom())
  const DARK = roomEvent(makeRoom({ name: '', obscured: 'dark' }))
  const at = (seq: number, event: ServerEvent): LoggedEvent => ({ seq, event })
  const WAITING = SERVER_EVENT_SAMPLES['mail:waiting']
  /** 안내가 몇째 항목인지. */
  const place = () => items().findIndex((item) => item.contains(steps()))

  it.each([
    ['띠', PLAZA],
    ['가려진 방의 문구', DARK],
  ])('처음 온 방의 %s 바로 뒤에 놓인다', (_name, room) => {
    const firstSteps = shown()
    const before = [at(0, WAITING)]
    const { rerender } = render(<GameLog events={before} firstSteps={firstSteps} />)
    expect(place()).toBe(0)

    const events = [...before, at(1, room), at(2, WAITING)]
    rerender(<GameLog events={events} firstSteps={firstSteps} />)

    expect(place()).toBe(2)
  })

  it('내 명령이 섞여 있어도 처음 온 방의 바로 뒤다', () => {
    const commands = [
      { seq: 0, text: '봐' },
      { seq: 2, text: '북' },
    ]
    render(<GameLog events={[at(1, PLAZA)]} commands={commands} firstSteps={shown()} />)

    expect(place()).toBe(2)
  })

  it('다른 방으로 옮기거나 탭을 바꿔도 처음 온 방의 뒤에 남는다', () => {
    const firstSteps = shown()
    const events = [at(0, PLAZA), at(1, WAITING)]
    const { rerender } = render(<GameLog events={events} firstSteps={firstSteps} />)

    rerender(<GameLog events={[...events, at(2, ALLEY)]} firstSteps={firstSteps} />)
    expect(place()).toBe(1)

    fireEvent.click(screen.getByRole('button', { name: '전투' }))
    fireEvent.click(screen.getByRole('button', { name: '전체' }))
    expect(place()).toBe(1)
  })

  it('다른 탭에 있는 동안 여러 방이 왔으면 `전체`로 돌아올 때 가장 최근 방의 뒤에 놓인다', () => {
    const firstSteps = shown()
    const { rerender } = render(<GameLog events={[]} firstSteps={firstSteps} />)
    fireEvent.click(screen.getByRole('button', { name: '대화' }))
    const events = [at(0, PLAZA), at(1, ALLEY), at(2, WAITING)]
    rerender(<GameLog events={events} firstSteps={firstSteps} />)

    fireEvent.click(screen.getByRole('button', { name: '전체' }))

    expect(place()).toBe(2)
  })

  it('StrictMode에서도 처음 본 방의 바로 뒤에 하나만 있고, 다른 방이 와도 그대로다', () => {
    const firstSteps = shown()
    const allSteps = () => screen.getAllByRole('region', { name: '처음 오셨나요?' })
    const events = [at(0, WAITING), at(1, PLAZA)]
    const { rerender } = render(<GameLog events={events.slice(0, 1)} firstSteps={firstSteps} />, {
      wrapper: StrictMode,
    })

    rerender(<GameLog events={events} firstSteps={firstSteps} />)
    expect(allSteps()).toHaveLength(1)
    expect(place()).toBe(2)

    rerender(<GameLog events={[...events, at(2, ALLEY)]} firstSteps={firstSteps} />)
    expect(allSteps()).toHaveLength(1)
    expect(place()).toBe(2)
  })

  it('처음 온 방이 상한으로 빠지면 다른 방이 있어도 첫 항목이다', () => {
    const firstSteps = shown()
    const { rerender } = render(<GameLog events={[at(0, PLAZA)]} firstSteps={firstSteps} />)

    rerender(<GameLog events={[at(1, WAITING), at(2, ALLEY)]} firstSteps={firstSteps} />)

    expect(place()).toBe(0)
  })

  it('이미 여러 방이 있는 로그를 새로 그리면(재접속) 가장 최근 방의 뒤에 놓인다', () => {
    const events = [at(0, PLAZA), at(1, ALLEY), at(2, WAITING)]
    render(<GameLog events={events} firstSteps={shown()} />)

    expect(place()).toBe(2)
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
  /** 방 띠, 안내, 나머지 줄의 차례다. 누르면 닫힌 로그로 다시 그린다. */
  function renderDismissable() {
    const room: LoggedEvent = { seq: 0, event: roomEvent(makeRoom()) }
    const events = [room, ...lines(INITIAL).slice(1)]
    const dismiss = vi.fn(() =>
      view.rerender(<GameLog events={events} firstSteps={{ dismissed: true, dismiss }} />),
    )
    const view = render(<GameLog events={events} firstSteps={shown(dismiss)} />)
    return { dismiss }
  }

  // 안내의 위쪽은 20px, 아래쪽은 40px 자리다.
  it.each([
    ['안내의 위쪽이 보이면 움직이지 않는다', 10, () => 10],
    ['안내의 위쪽이 맨 위에 닿아 있어도 움직이지 않는다', 20, () => 20],
    ['안내의 위쪽이 가려졌으면 있던 자리가 맨 위에 온다', 30, () => 20],
    ['안내가 위로 다 지나갔어도 있던 자리가 맨 위에 온다', 200, () => 20],
    ['바닥을 따라가던 중이면 바닥에 남는다', 420, bottom],
    ['바닥에서 40px까지는 따라가던 중이다', 380, () => 380],
    ['바닥에서 41px부터는 올려 읽던 중이다', 379, () => 20],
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
