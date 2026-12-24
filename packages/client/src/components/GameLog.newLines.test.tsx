import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createRef, Profiler } from 'react'
import type { ServerEvent } from 'shared/protocol'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { SERVER_EVENT_SAMPLES } from '../test/serverEventSamples.testutil'
import type { LoggedCommand, LoggedEvent } from '../transport/wsClient'
import { GameLog, type GameLogHandle } from './GameLog'
import type { ChatStreamChannel } from './streamChannel'

// 올려 읽는 동안 온 새 글의 버튼(web-client-new-lines-button 스펙 §3). 세는 규칙은 gameLogRows.newLines.test.ts가,
// 실제 배치는 e2e/newLines.spec.ts가 본다. jsdom에는 레이아웃과 ResizeObserver가 없어 둘을 흉내 낸다.

/** 처음 있는 줄의 수. 내용의 높이는 800px이다. */
const INITIAL = 40
const layout = { lineHeight: 20, clientHeight: 400, scrollTop: 0 }
let notifyResize: () => void

class FakeResizeObserver {
  constructor(callback: () => void) {
    notifyResize = callback
  }
  observe(): void {}
  disconnect(): void {}
}

const gameLog = () => screen.getByRole('log', { name: '기록' })
const contentHeight = () => document.querySelectorAll('[role="log"] li').length * layout.lineHeight
const bottom = () => Math.max(0, contentHeight() - layout.clientHeight)

beforeEach(() => {
  Object.assign(layout, { lineHeight: 20, clientHeight: 400, scrollTop: 0 })
  vi.stubGlobal('ResizeObserver', FakeResizeObserver)
  vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(contentHeight)
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(() => layout.clientHeight)
  // 브라우저처럼 끝을 넘는 위치는 끝으로 맞춘다. 내용이 줄었을 때도 같다.
  vi.spyOn(Element.prototype, 'scrollTop', 'get').mockImplementation(() =>
    Math.min(layout.scrollTop, bottom()),
  )
  vi.spyOn(Element.prototype, 'scrollTop', 'set').mockImplementation((value) => {
    layout.scrollTop = Math.min(value, bottom())
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const NOTICE = SERVER_EVENT_SAMPLES['mail:waiting']
const LISTING: ServerEvent = {
  type: 'board:listing',
  entries: [{ number: 11, author: '영희', postedAt: 0, lineCount: 5, readnum: 3, title: '인사' }],
}
const SAID = SERVER_EVENT_SAMPLES['chat:said']
const SAY: ReadonlySet<ChatStreamChannel> = new Set(['say'])

/** seq가 from부터 이어지는 줄. */
function lines(count: number, from = 0, event: ServerEvent = NOTICE): LoggedEvent[] {
  return Array.from({ length: count }, (_, index) => ({ seq: from + index, event }))
}

/** 처음 줄들 뒤에 이벤트를 이어 붙인다. */
function withMore(...events: readonly ServerEvent[]): LoggedEvent[] {
  return [...lines(INITIAL), ...events.map((event, index) => ({ seq: INITIAL + index, event }))]
}

/** 바닥에서 distance만큼 위의 자리로 옮긴다. scroll 이벤트는 아직 오지 않았다. */
function moveUp(distance: number): void {
  layout.scrollTop = bottom() - distance
}

function scrollUp(distance: number): void {
  moveUp(distance)
  fireEvent.scroll(gameLog())
}

function resizeTo(clientHeight: number): void {
  layout.clientHeight = clientHeight
  act(() => notifyResize())
}

/** 버튼의 글. 버튼이 없으면 null이다. */
const label = () => screen.queryByRole('button', { name: /맨 아래로/ })?.textContent ?? null
const labelOf = (count: string) => `새 글 ${count} · 맨 아래로`
const theButton = () => screen.getByRole('button', { name: labelOf('1개') })

/** 바닥에 있고 버튼이 없다. */
function expectFollowing(): void {
  expect(gameLog().scrollTop).toBe(bottom())
  expect(label()).toBeNull()
}

/** 200px 위에서 읽는 중인 로그. */
function renderUp() {
  const view = render(<GameLog events={lines(INITIAL)} />)
  scrollUp(200)
  return view
}

/** 그 뒤에 줄 count개가 온 로그. */
function renderBehind(count = 1) {
  const view = renderUp()
  view.rerender(<GameLog events={lines(INITIAL + count)} />)
  expect(label()).not.toBeNull()
  return view
}

describe('새 글 버튼이 보이는 때', () => {
  it('올려 읽는 동안 온 줄의 수를 적는다', () => {
    const { rerender } = renderUp()
    expect(label()).toBeNull()

    rerender(<GameLog events={lines(INITIAL + 1)} />)
    expect(label()).toBe(labelOf('1개'))

    // 더 움직여도 처음 떠난 때부터 센다.
    scrollUp(300)
    rerender(<GameLog events={lines(INITIAL + 3)} />)
    expect(label()).toBe(labelOf('3개'))
    expect(layout.scrollTop).toBe(120)
  })

  it.each([
    [40, null],
    [41, labelOf('1개')],
  ])('바닥에서 %ipx 위에서 온 줄이면 버튼은 %s', (distance, expected) => {
    const { rerender } = render(<GameLog events={lines(INITIAL)} />)
    scrollUp(distance)

    rerender(<GameLog events={lines(INITIAL + 1)} />)

    expect(label()).toBe(expected)
  })

  it.each([
    [99, labelOf('99개')],
    [100, labelOf('99+')],
  ])('%i개면 `%s`', (count, expected) => {
    renderBehind(count)
    expect(label()).toBe(expected)
  })

  it('scroll 이벤트가 오기 전에 붙은 줄도 센다', () => {
    const { rerender } = render(<GameLog events={lines(INITIAL)} />)

    moveUp(200)
    rerender(<GameLog events={lines(INITIAL + 1)} />)
    expect(label()).toBe(labelOf('1개'))

    fireEvent.scroll(gameLog())
    expect(label()).toBe(labelOf('1개'))
  })

  it('알림은 세고, 그리지 않는 이벤트와 내 명령 줄은 세지 않는다', () => {
    const { rerender } = renderUp()
    const command: LoggedCommand = { seq: INITIAL + 1, text: '동' }
    const notice: LoggedCommand = { seq: INITIAL + 2, text: '연결이 끊겼습니다', notice: true }
    const events = withMore(SERVER_EVENT_SAMPLES['character:stats'])

    rerender(<GameLog events={events} commands={[command]} />)
    expect(label()).toBeNull()

    rerender(<GameLog events={events} commands={[command, notice]} />)
    expect(label()).toBe(labelOf('1개'))
  })

  it('상한으로 빠진 줄은 개수에서 빠지고, 빠져서 바닥에 닿으면 버튼도 사라진다', () => {
    const { rerender } = renderBehind(60)
    expect(label()).toBe(labelOf('60개'))

    // 처음 줄이 모두, 새 글도 앞의 10개가 빠졌다. 남은 내용은 아직 넘친다.
    rerender(<GameLog events={lines(50, INITIAL + 10)} />)
    expect(label()).toBe(labelOf('50개'))

    const stats = lines(1, INITIAL + 60, SERVER_EVENT_SAMPLES['character:stats'])
    rerender(<GameLog events={[...lines(20, INITIAL + 40), ...stats]} />)
    expectFollowing()
  })
})

describe('새 글 버튼과 채널 표시', () => {
  it('끈 채널의 줄은 개수에서 빠지고, 다시 켜면 돌아온다', () => {
    const events = withMore(SAID, NOTICE, SAID)
    const { rerender } = renderUp()
    rerender(<GameLog events={events} />)
    expect(label()).toBe(labelOf('3개'))

    rerender(<GameLog events={events} hidden={SAY} />)
    expect(label()).toBe(labelOf('1개'))

    rerender(<GameLog events={events} />)
    expect(label()).toBe(labelOf('3개'))
  })

  it.each<[string, ServerEvent[], LoggedCommand[]]>([
    ['숨긴 줄은 채널을 켜도', [SAID, SAID], []],
    ['알림은', [], [{ seq: INITIAL, text: '연결이 끊겼습니다', notice: true }]],
  ])('떠나기 전에 온 %s 세지 않는다', (_name, before, commands) => {
    const events = withMore(...before)
    const more = [...events, ...lines(1, INITIAL + 2)]
    const { rerender } = render(<GameLog events={events} commands={commands} hidden={SAY} />)
    scrollUp(200)

    rerender(<GameLog events={more} commands={commands} hidden={SAY} />)
    expect(label()).toBe(labelOf('1개'))

    rerender(<GameLog events={more} commands={commands} />)
    expect(label()).toBe(labelOf('1개'))
  })

  it('채널을 꺼 내용이 줄어 바닥에 닿으면 scroll 이벤트가 없어도 따라간다', () => {
    const events = [...lines(INITIAL), ...lines(10, INITIAL, SAID)]
    const more = [...events, ...lines(1, INITIAL + 10)]
    const { rerender } = render(<GameLog events={events} />)
    scrollUp(150)
    rerender(<GameLog events={more} />)
    expect(label()).toBe(labelOf('1개'))

    rerender(<GameLog events={more} hidden={SAY} />)

    expectFollowing()
  })
})

describe('새 글 버튼이 사라지는 때', () => {
  it.each([
    ['누르면', {}],
    ['글을 쓰는 중이거나 연결이 끊겨도 누르면', { composing: true, disabled: true }],
  ])('%s 바닥으로 가고, 그 뒤의 줄을 따라간다', async (_name, props) => {
    const { rerender } = renderBehind()
    rerender(<GameLog events={lines(INITIAL + 1)} {...props} />)

    await userEvent.setup().click(theButton())
    expectFollowing()

    rerender(<GameLog events={lines(INITIAL + 2)} {...props} />)
    expectFollowing()
  })

  it.each([0, 40])('바닥에서 %ipx까지 스스로 내리면 사라진다', (distance) => {
    renderBehind()
    scrollUp(distance)
    expect(label()).toBeNull()
  })

  it('탭을 바꾸면 사라지고, 돌아와도 없다', () => {
    renderBehind()

    for (const name of ['대화', '전체']) {
      fireEvent.click(screen.getByRole('button', { name }))
      expect(label()).toBeNull()
    }
  })

  it('표의 버튼을 눌러 바닥으로 내려가면 사라진다', () => {
    const onRun = vi.fn()
    const { rerender } = render(<GameLog events={withMore(LISTING)} onRun={onRun} />)
    scrollUp(200)
    rerender(<GameLog events={withMore(LISTING, NOTICE)} onRun={onRun} />)
    expect(label()).toBe(labelOf('1개'))

    fireEvent.click(within(gameLog()).getByRole('button', { name: /인사/ }))

    expect(onRun).toHaveBeenCalledOnce()
    expectFollowing()
  })

  it.each(['전체', '전투'])('`%s` 탭에서 showLatest로 바닥에 가면 사라진다', (tab) => {
    const ref = createRef<GameLogHandle>()
    const aggro = SERVER_EVENT_SAMPLES['combat:aggro']
    const { rerender } = render(<GameLog ref={ref} events={lines(INITIAL, 0, aggro)} />)
    fireEvent.click(screen.getByRole('button', { name: tab }))
    scrollUp(200)
    rerender(<GameLog ref={ref} events={lines(INITIAL + 1, 0, aggro)} />)
    expect(label()).toBe(labelOf('1개'))

    act(() => ref.current?.showLatest())

    expectFollowing()
  })
})

describe('새 글 버튼과 칸의 크기', () => {
  it('칸이 낮아져도 그대로이고, 커져서 바닥에 닿으면 사라진다', () => {
    renderBehind()

    resizeTo(300)
    expect(layout.scrollTop).toBe(200)
    expect(label()).toBe(labelOf('1개'))

    resizeTo(500)
    expect(label()).toBe(labelOf('1개'))

    resizeTo(580)
    expect(label()).toBeNull()
  })

  it.each([
    ['칸이 낮아진', { clientHeight: 300 }],
    ['칸이 커진', { clientHeight: 500 }],
    ['내용이 길어진', { lineHeight: 30 }],
  ])('바닥에 있으면 %s 것을 알기 전에 온 줄에도 버튼이 없다', (_name, changed) => {
    const { rerender } = render(<GameLog events={lines(INITIAL)} />)

    Object.assign(layout, changed)
    rerender(<GameLog events={lines(INITIAL + 1)} />)
    expect(label()).toBeNull()

    act(() => notifyResize())
    expectFollowing()
  })

  it('브라우저가 위치를 끌어내린 채 다시 그려도 크기 알림이 오면 바닥으로 돌아간다', () => {
    const events = lines(INITIAL)
    const { rerender } = render(<GameLog events={events} />)

    moveUp(150)
    layout.clientHeight = 300
    rerender(<GameLog events={events} />)
    act(() => notifyResize())
    expect(layout.scrollTop).toBe(bottom())

    rerender(<GameLog events={lines(INITIAL + 1)} />)
    expect(label()).toBeNull()
  })
})

describe('새 글 버튼의 자리와 초점', () => {
  it('로그, 보기 탭의 묶음, 라이브 영역의 밖에 있고 이름이 보이는 글과 같다', () => {
    renderBehind()

    const button = theButton()
    expect(button).toHaveTextContent(labelOf('1개'))
    expect(button).not.toHaveAttribute('aria-label')
    expect(gameLog()).not.toContainElement(button)
    expect(screen.getByRole('group', { name: '보기' })).not.toContainElement(button)
    expect(button.closest('[aria-live], [role="status"], [role="alert"], [role="log"]')).toBeNull()
  })

  it.each(['{Enter}', ' '])('키보드(%s)로 누르면 초점이 스크롤 칸으로 간다', async (key) => {
    const user = userEvent.setup()
    renderBehind()
    const focus = vi.spyOn(gameLog(), 'focus')
    act(() => theButton().focus())

    await user.keyboard(key)

    expect(label()).toBeNull()
    expect(gameLog()).toHaveFocus()
    expect(focus).toHaveBeenCalledExactlyOnceWith({ preventScroll: true })
  })

  it('초점이 있는 채 채널을 꺼 사라져도 초점이 스크롤 칸으로 간다', () => {
    const { rerender } = renderUp()
    rerender(<GameLog events={withMore(SAID)} />)
    act(() => theButton().focus())

    rerender(<GameLog events={withMore(SAID)} hidden={SAY} />)

    expect(label()).toBeNull()
    expect(gameLog()).toHaveFocus()
  })

  it('버튼에 초점이 없었으면 옮기지 않는다', () => {
    renderBehind()
    // React가 커밋 뒤에 초점을 되돌리므로 부른 적이 있는지도 본다.
    const focus = vi.spyOn(gameLog(), 'focus')
    const tab = screen.getByRole('button', { name: '전체' })
    act(() => tab.focus())

    scrollUp(0)

    expect(label()).toBeNull()
    expect(focus).not.toHaveBeenCalled()
    expect(tab).toHaveFocus()
  })
})

describe('새 글 버튼과 다시 그리기', () => {
  it('바닥 근처나 떠나 있는 동안에 스크롤해도 다시 그리지 않는다', () => {
    const onRender = vi.fn()
    render(
      <Profiler id="log" onRender={onRender}>
        <GameLog events={lines(INITIAL)} />
      </Profiler>,
    )
    onRender.mockClear()

    for (const distance of [10, 0, 30]) scrollUp(distance)
    expect(onRender).not.toHaveBeenCalled()

    scrollUp(100)
    onRender.mockClear()
    for (const distance of [200, 300, 100]) scrollUp(distance)
    expect(onRender).not.toHaveBeenCalled()
  })
})
