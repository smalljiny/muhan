import { act, fireEvent, render, screen } from '@testing-library/react'
import { Profiler, StrictMode } from 'react'
import type { ServerEvent } from 'shared/protocol'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { SERVER_EVENT_SAMPLES as S } from '../test/serverEventSamples.testutil'
import type { LoggedEvent } from '../transport/wsClient'
import { GameLog, type GameLogProps } from './GameLog'
import type { ChatStreamChannel } from './streamChannel'

// 안 보는 사이에 온 이야기의 점과 문서 제목(web-client-unseen-tells 스펙 §3). 세는 규칙은 unseenTells.test.ts가,
// 실제 배치는 e2e/unseenTells.spec.ts가 본다. jsdom에는 레이아웃이 없어 흉내 낸다.

const LINE_HEIGHT = 20
const CLIENT_HEIGHT = 400
/** 처음 있는 줄의 수. 내용의 높이는 800px이다. */
const INITIAL = 40
const TITLE = '무한'
const TOLD = S['chat:told']
const SAID = S['chat:said']
const TELL_OFF: ReadonlySet<ChatStreamChannel> = new Set(['tell'])

let position = 0
let visibility: DocumentVisibilityState = 'visible'
let titleBefore = ''

const gameLog = () => screen.getByRole('log', { name: '기록' })
const contentHeight = () => document.querySelectorAll('[role="log"] li').length * LINE_HEIGHT
const bottom = () => Math.max(0, contentHeight() - CLIENT_HEIGHT)

beforeEach(() => {
  position = 0
  visibility = 'visible'
  titleBefore = document.title
  document.title = TITLE
  vi.spyOn(Document.prototype, 'visibilityState', 'get').mockImplementation(() => visibility)
  vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(contentHeight)
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(CLIENT_HEIGHT)
  vi.spyOn(Element.prototype, 'scrollTop', 'get').mockImplementation(() =>
    Math.min(position, bottom()),
  )
  vi.spyOn(Element.prototype, 'scrollTop', 'set').mockImplementation((value) => {
    position = Math.min(value, bottom())
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  document.title = titleBefore
})

/** seq가 from부터 이어지는 줄. */
function lines(count: number, event: ServerEvent, from = 0): LoggedEvent[] {
  return Array.from({ length: count }, (_, index) => ({ seq: from + index, event }))
}

/** 처음 줄이 있는 로그. arrive는 이벤트를 이어 붙이고, setProps는 채널 표시를 바꾸고, trim은 앞의 줄을 뺀다. */
function renderLog(initial = lines(INITIAL, SAID)) {
  let events = initial
  let props: Pick<GameLogProps, 'hidden'> = {}
  const view = render(<GameLog events={events} {...props} />)
  const update = () => view.rerender(<GameLog events={events} {...props} />)
  return {
    unmount: view.unmount,
    arrive: (...added: readonly ServerEvent[]) => {
      const from = (events.at(-1)?.seq ?? -1) + 1
      events = [...events, ...added.map((event, index) => ({ seq: from + index, event }))]
      update()
    },
    trim: (count: number) => {
      events = events.slice(count)
      update()
    },
    setProps: (next: typeof props) => {
      props = next
      update()
    },
  }
}

const tabButton = (label: string) => screen.getByRole('button', { name: new RegExp(`^${label}`) })
const openTab = (label: string) => fireEvent.click(tabButton(label))

/** 바닥에서 distance만큼 위의 자리로 옮긴다. scroll 이벤트는 아직 오지 않았다. */
function moveUp(distance: number): void {
  position = bottom() - distance
}

function scrollUp(distance: number): void {
  moveUp(distance)
  fireEvent.scroll(gameLog())
}

function setVisibility(next: DocumentVisibilityState): void {
  visibility = next
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'))
  })
}

/** 점과 접근성 이름이 함께 안 본 이야기 count개를 나타낸다. 0이면 점이 없다. */
function expectUnseen(count: number): void {
  const button = tabButton('대화')
  expect(button).toHaveAccessibleName(count === 0 ? '대화' : `대화, 안 본 이야기 ${count}개`)
  expect(button.querySelectorAll('[aria-hidden="true"]')).toHaveLength(count === 0 ? 0 : 1)
  expect(button).toHaveTextContent(/^대화$/)
}

describe('안 본 이야기로 세는 때', () => {
  it.each<[string, () => void]>([
    ['`전투` 탭을 보는 동안', () => openTab('전투')],
    ['올려 읽는 동안', () => scrollUp(200)],
    ['문서가 가려진 동안', () => setVisibility('hidden')],
  ])('%s 온 이야기를 센다', (_name, leave) => {
    const log = renderLog()
    leave()
    expectUnseen(0)

    log.arrive(TOLD)
    expectUnseen(1)

    log.arrive(SAID, TOLD)
    expectUnseen(2)
  })

  it.each(['전체', '대화'])('`%s` 탭에서 보는 중에 온 것은 자리를 떠나도 세지 않는다', (tab) => {
    const log = renderLog()
    openTab(tab)
    log.arrive(TOLD)

    scrollUp(200)
    expectUnseen(0)
    setVisibility('hidden')
    expectUnseen(0)
    expect(document.title).toBe(TITLE)
    openTab('전투')
    log.arrive(SAID)
    expectUnseen(0)
  })

  it('내가 보낸 이야기와 다른 채널은 세지 않는다', () => {
    const log = renderLog()
    openTab('전투')
    log.arrive(S['chat:tellSent'], SAID, S['group:said'], S['family:said'], S['chat:notice'])
    expectUnseen(0)
  })

  it('밀려난 대화에도 없는 이야기는 수에서 빠진다', () => {
    const log = renderLog([])
    openTab('전투')
    log.arrive(TOLD, TOLD, SAID)
    expectUnseen(2)

    log.trim(1)
    expectUnseen(1)
    log.trim(1)
    expectUnseen(0)
  })

  it('로그가 새로 만들어질 때 이미 있던 이야기는 세지 않는다', () => {
    const first = renderLog()
    openTab('전투')
    first.arrive(TOLD)
    expectUnseen(1)
    first.unmount()

    setVisibility('hidden')
    const second = renderLog(lines(INITIAL, TOLD))
    expectUnseen(0)
    expect(document.title).toBe(TITLE)

    second.arrive(TOLD)
    expectUnseen(1)
    expect(document.title).toBe(`(1) ${TITLE}`)
  })

  it('StrictMode에서도 한 번만 센다', () => {
    const events = lines(3, TOLD)
    const { rerender } = render(<GameLog events={events} />, { wrapper: StrictMode })
    openTab('전투')
    expectUnseen(0)

    rerender(<GameLog events={[...events, ...lines(1, TOLD, 3)]} />)
    expectUnseen(1)

    setVisibility('hidden')
    rerender(<GameLog events={[...events, ...lines(2, TOLD, 3)]} />)
    expectUnseen(2)
    expect(document.title).toBe(`(1) ${TITLE}`)
  })
})

describe('이야기가 온 커밋에 보는 중인지가 함께 바뀌는 때', () => {
  it('scroll 이벤트가 오기 전에 온 이야기도 센다', () => {
    const log = renderLog()
    moveUp(200)
    log.arrive(TOLD)
    expectUnseen(1)
  })

  it('올려 읽던 탭에서 `전체` 탭으로 바꾸는 커밋에 온 이야기는 본 것이다', () => {
    // 공격 줄은 `전투`와 `전체` 탭에 모두 보여 두 탭이 모두 넘친다.
    const log = renderLog(lines(INITIAL, S['combat:aggro']))
    openTab('전투')
    scrollUp(200)

    act(() => {
      openTab('전체')
      log.arrive(TOLD)
    })

    expectUnseen(0)
  })

  it('`전투` 탭으로 바꾸는 커밋에 온 이야기는 센다', () => {
    const log = renderLog()
    act(() => {
      openTab('전투')
      log.arrive(TOLD)
    })
    expectUnseen(1)
  })

  it('문서가 가려지는 커밋에 온 이야기는 제목에도 센다', () => {
    const log = renderLog()
    act(() => {
      setVisibility('hidden')
      log.arrive(TOLD)
    })
    expectUnseen(1)
    expect(document.title).toBe(`(1) ${TITLE}`)
  })
})

describe('본 것이 되는 때', () => {
  it('`대화` 탭으로 가면 지워지고, `전체` 탭으로 돌아온 것으로는 지워지지 않는다', () => {
    const log = renderLog()
    openTab('전투')
    log.arrive(TOLD, TOLD)
    openTab('전체')
    expectUnseen(2)
    openTab('대화')
    expectUnseen(0)
    openTab('전체')
    expectUnseen(0)
  })

  it('`대화` 탭에서도 올려 읽는 동안에는 남고, 바닥까지 내리면 지워진다', () => {
    const log = renderLog()
    openTab('대화')
    scrollUp(200)
    log.arrive(TOLD)
    expectUnseen(1)
    expect(tabButton('대화')).toHaveAttribute('aria-pressed', 'true')

    scrollUp(0)
    expectUnseen(0)
  })

  it('`대화` 탭을 연 채 문서가 가려졌으면 다시 보일 때 지워진다', () => {
    const log = renderLog()
    openTab('대화')
    setVisibility('hidden')
    log.arrive(TOLD)
    expectUnseen(1)

    setVisibility('visible')
    expectUnseen(0)
  })
})

describe('이야기 채널을 끈 동안', () => {
  /** 채널을 끄기 전에 하나, 끈 채 `대화` 탭의 바닥에서 하나, 문서가 가려진 뒤 하나가 왔다. */
  function renderOff() {
    const log = renderLog()
    openTab('전투')
    log.arrive(TOLD)
    log.setProps({ hidden: TELL_OFF })
    openTab('대화')
    log.arrive(TOLD)
    expectUnseen(0)
    setVisibility('hidden')
    log.arrive(TOLD)
    expectUnseen(0)
    expect(document.title).toBe(TITLE)
    return log
  }

  it('점과 제목에 없고, `전체` 탭에서 다시 켜면 그동안 온 것까지 나타난다', () => {
    const log = renderOff()
    setVisibility('visible')
    expectUnseen(0)

    openTab('전체')
    log.setProps({})
    expectUnseen(3)
  })

  it('문서가 가려진 채 다시 켜면 제목에도 가려진 뒤에 온 수가 나타난다', () => {
    const log = renderOff()
    log.setProps({})
    expectUnseen(3)
    expect(document.title).toBe(`(1) ${TITLE}`)
  })

  it('`대화` 탭의 바닥에서 다시 켜면 바로 본 것이 된다', () => {
    const log = renderOff()
    setVisibility('visible')
    log.setProps({})
    expectUnseen(0)

    openTab('전체')
    expectUnseen(0)
  })
})

describe('문서 제목', () => {
  it('가려진 뒤에 온 수를 적고, 다시 보이면 되돌린다. 탭의 점은 남는다', () => {
    const log = renderLog()
    openTab('전투')
    log.arrive(TOLD)
    expect(document.title).toBe(TITLE)

    setVisibility('hidden')
    expect(document.title).toBe(TITLE)
    log.arrive(TOLD, TOLD)
    expect(document.title).toBe(`(2) ${TITLE}`)
    expectUnseen(3)

    setVisibility('visible')
    expect(document.title).toBe(TITLE)
    expectUnseen(3)
  })

  it('두 번째로 가려졌을 때는 그 뒤에 온 것만 센다', () => {
    const log = renderLog()
    setVisibility('hidden')
    log.arrive(TOLD, TOLD)
    setVisibility('visible')

    setVisibility('hidden')
    expect(document.title).toBe(TITLE)
    log.arrive(TOLD)
    expect(document.title).toBe(`(1) ${TITLE}`)
    expectUnseen(3)
  })

  it('99개까지는 수를, 100개부터는 99+를 적는다. 접근성 이름은 수를 그대로 적는다', () => {
    const log = renderLog()
    setVisibility('hidden')
    log.arrive(...Array.from({ length: 99 }, () => TOLD))
    expect(document.title).toBe(`(99) ${TITLE}`)

    log.arrive(TOLD)
    expect(document.title).toBe(`(99+) ${TITLE}`)
    expectUnseen(100)
  })

  it('로그가 사라지면 되돌린다', () => {
    const log = renderLog()
    setVisibility('hidden')
    log.arrive(TOLD)
    expect(document.title).toBe(`(1) ${TITLE}`)

    log.unmount()
    expect(document.title).toBe(TITLE)
  })
})

describe('점과 다시 그리기', () => {
  it('점이 생겨도 라이브 영역으로 알리지 않는다', () => {
    const LIVE = '[aria-live], [role="status"], [role="alert"], [role="log"]'
    const log = renderLog()
    openTab('전투')
    log.arrive(TOLD)

    expectUnseen(1)
    expect(tabButton('대화').closest(LIVE)).toBeNull()
    expect([...document.querySelectorAll(LIVE)]).toEqual([gameLog()])
  })

  it('안 본 것이 바뀌지 않으면 줄이 와도 한 번만 그린다', () => {
    const onRender = vi.fn()
    const log = (count: number, event: ServerEvent) => (
      <Profiler id="log" onRender={onRender}>
        <GameLog events={[...lines(INITIAL, SAID), ...lines(count, event, INITIAL)]} />
      </Profiler>
    )
    const { rerender } = render(log(0, TOLD))
    // React는 마운트 뒤 첫 갱신에서 바뀐 것이 없는 커밋을 한 번 더 알린다. 그 뒤부터 센다.
    rerender(log(1, TOLD))
    onRender.mockClear()

    rerender(log(2, TOLD))
    expect(onRender).toHaveBeenCalledOnce()
  })
})
