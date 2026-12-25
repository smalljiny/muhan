import { act, fireEvent, render, screen } from '@testing-library/react'
import { StrictMode } from 'react'
import type { ServerEvent } from 'shared/protocol'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { SERVER_EVENT_SAMPLES as S } from '../test/serverEventSamples.testutil'
import type { LoggedEvent } from '../transport/wsClient'
import { GameLog, type GameLogProps } from './GameLog'
import type { ChatStreamChannel } from './streamChannel'

// 안 보는 사이에 이야기가 온 것을 부르는 쪽에 알리는 때(tell-sound 스펙 §3.1). 점과 제목은 GameLog.unseenTells.test.tsx가,
// 소리는 App.tellSound.test.tsx가 본다. jsdom에는 레이아웃이 없어 흉내 낸다.

const LINE_HEIGHT = 20
const CLIENT_HEIGHT = 400
/** 처음 있는 줄의 수. 내용의 높이는 800px이다. */
const INITIAL = 40
const TOLD = S['chat:told']
const SAID = S['chat:said']
const TELL_OFF: ReadonlySet<ChatStreamChannel> = new Set(['tell'])

let position = 0
let visibility: DocumentVisibilityState = 'visible'

const contentHeight = () => document.querySelectorAll('[role="log"] li').length * LINE_HEIGHT
const bottom = () => Math.max(0, contentHeight() - CLIENT_HEIGHT)

beforeEach(() => {
  position = 0
  visibility = 'visible'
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
})

/** seq가 from부터 이어지는 줄. */
function lines(count: number, event: ServerEvent, from = 0): LoggedEvent[] {
  return Array.from({ length: count }, (_, index) => ({ seq: from + index, event }))
}

type Props = Pick<GameLogProps, 'hidden' | 'onUnseenTell'>

/** 처음 줄이 있는 로그. arrive는 이벤트를 이어 붙이고, trim은 앞의 줄을 빼고, setProps는 준 것만 바꾼다. */
function renderLog(initial = lines(INITIAL, SAID)) {
  const onUnseenTell = vi.fn()
  let events = initial
  let props: Props = { onUnseenTell }
  const ui = () => <GameLog events={events} {...props} />
  const view = render(ui(), { wrapper: StrictMode })
  const update = () => view.rerender(ui())
  return {
    onUnseenTell,
    arrive: (...added: readonly ServerEvent[]) => {
      const from = (events.at(-1)?.seq ?? -1) + 1
      events = [...events, ...added.map((event, index) => ({ seq: from + index, event }))]
      update()
    },
    trim: (count: number) => {
      events = events.slice(count)
      update()
    },
    setProps: (next: Props) => {
      props = { ...props, ...next }
      update()
    },
  }
}

const tabButton = (label: string) => screen.getByRole('button', { name: new RegExp(`^${label}`) })
const openTab = (label: string) => fireEvent.click(tabButton(label))
const expectUnseen = (count: number) =>
  expect(tabButton('대화')).toHaveAccessibleName(
    count === 0 ? '대화' : `대화, 안 본 이야기 ${count}개`,
  )

function scrollUp(): void {
  position = bottom() - 200
  fireEvent.scroll(screen.getByRole('log', { name: '기록' }))
}

function setVisibility(next: DocumentVisibilityState): void {
  visibility = next
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'))
  })
}

// 알리지 않는 경우마다 끝에 알리는 이야기 하나를 받아, 알림이 이어져 있는데도 부르지 않았음을 보인다.
describe('안 보는 사이에 이야기가 오면 알린다', () => {
  it.each<[string, () => void]>([
    ['`전투` 탭을 보는 동안', () => openTab('전투')],
    ['올려 읽는 동안', scrollUp],
    ['문서가 가려진 동안', () => setVisibility('hidden')],
  ])('%s 올 때마다 한 번씩 알린다', (_name, leave) => {
    const { onUnseenTell, arrive } = renderLog()
    leave()
    expect(onUnseenTell).not.toHaveBeenCalled()

    arrive(TOLD)
    expect(onUnseenTell).toHaveBeenCalledTimes(1)
    arrive(SAID)
    expect(onUnseenTell).toHaveBeenCalledTimes(1)
    arrive(TOLD)
    expect(onUnseenTell).toHaveBeenCalledTimes(2)
  })

  it('한 번에 여럿이 와도 한 번만 알린다', () => {
    const { onUnseenTell, arrive } = renderLog()
    openTab('전투')
    arrive(TOLD, SAID, TOLD, TOLD, SAID)
    expectUnseen(3)
    expect(onUnseenTell).toHaveBeenCalledTimes(1)
  })

  it('받는 함수가 바뀐 것으로는 다시 알리지 않고, 다음 이야기는 새 함수에 알린다', () => {
    const { onUnseenTell, arrive, setProps } = renderLog()
    openTab('전투')
    arrive(TOLD)
    const next = vi.fn()
    setProps({ onUnseenTell: next })
    expect(next).not.toHaveBeenCalled()

    arrive(TOLD)
    expect(next).toHaveBeenCalledTimes(1)
    expect(onUnseenTell).toHaveBeenCalledTimes(1)
  })
})

describe('알리지 않는 때', () => {
  it.each(['전체', '대화'])('`%s` 탭의 바닥에서 보는 중에 온 이야기', (tab) => {
    const { onUnseenTell, arrive } = renderLog()
    openTab(tab)
    arrive(TOLD)
    openTab('전투')
    arrive(SAID)
    expect(onUnseenTell).not.toHaveBeenCalled()

    arrive(TOLD)
    expect(onUnseenTell).toHaveBeenCalledTimes(1)
  })

  it('내가 보낸 이야기와 다른 채널의 말', () => {
    const { onUnseenTell, arrive } = renderLog()
    openTab('전투')
    arrive(S['chat:tellSent'])
    arrive(SAID, S['group:said'], S['family:said'], S['chat:notice'])
    expect(onUnseenTell).not.toHaveBeenCalled()

    arrive(TOLD)
    expect(onUnseenTell).toHaveBeenCalledTimes(1)
  })

  it('처음 그릴 때 이미 있던 이야기', () => {
    visibility = 'hidden'
    const { onUnseenTell, arrive } = renderLog(lines(INITIAL, TOLD))
    openTab('전투')
    expect(onUnseenTell).not.toHaveBeenCalled()

    arrive(TOLD)
    expect(onUnseenTell).toHaveBeenCalledTimes(1)
  })

  it('이야기 채널을 끈 동안 온 이야기. 다시 켜도 지나간 것은 알리지 않는다', () => {
    const { onUnseenTell, arrive, setProps } = renderLog()
    openTab('전투')
    setProps({ hidden: TELL_OFF })
    arrive(TOLD)
    arrive(TOLD, SAID)
    expect(onUnseenTell).not.toHaveBeenCalled()

    setProps({ hidden: new Set() })
    expectUnseen(2)
    arrive(SAID)
    expect(onUnseenTell).not.toHaveBeenCalled()

    arrive(TOLD)
    expect(onUnseenTell).toHaveBeenCalledTimes(1)
  })

  it('안 본 이야기가 상한에 밀려나 빠질 때', () => {
    const { onUnseenTell, arrive, trim } = renderLog([])
    openTab('전투')
    arrive(TOLD, TOLD, SAID)
    onUnseenTell.mockClear()

    trim(1)
    expectUnseen(1)
    trim(1)
    expectUnseen(0)
    expect(onUnseenTell).not.toHaveBeenCalled()

    arrive(TOLD)
    expect(onUnseenTell).toHaveBeenCalledTimes(1)
  })

  it('`대화` 탭에서 보아 지워질 때', () => {
    const { onUnseenTell, arrive } = renderLog()
    openTab('전투')
    arrive(TOLD, TOLD)
    onUnseenTell.mockClear()

    openTab('대화')
    expectUnseen(0)
    openTab('전투')
    expect(onUnseenTell).not.toHaveBeenCalled()

    arrive(TOLD)
    expect(onUnseenTell).toHaveBeenCalledTimes(1)
  })
})
