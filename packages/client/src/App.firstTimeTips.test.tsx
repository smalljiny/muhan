import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode } from 'react'
import type { ServerEvent } from 'shared/protocol'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { App } from './App'
import { FIRST_STEPS_DISMISSED } from './components/firstStepsStorage'
import { TIPS } from './components/firstTimeTips'
import { driveToEntered, driveToResumed, emit, makeFakeSocket } from './test/appHarness.testutil'
import { openExtraInputs } from './test/extraInputs.testutil'
import { menuButton, menuItem } from './test/gameMenu.testutil'
import { inventorySnapshotEvent, makeItemView } from './test/inventoryFixtures.testutil'
import { button, PHONE, queryButton } from './test/phoneKeyboard.testutil'
import { makeRoom, roomEvent } from './test/roomFixtures.testutil'
import { SERVER_EVENT_SAMPLES as S } from './test/serverEventSamples.testutil'
import { makeStats, statsEvent } from './test/statsFixtures.testutil'
import { stubViewport } from './test/viewport.testutil'
import { EVENT_LOG_LIMIT, type SocketLike, type TipKind } from './transport/wsClient'

// 처음 생긴 일의 한 줄 안내(web-client-first-time-tips 스펙) — 그 일의 줄 뒤에 한 번만 나오는지 본다.

// 공용 하네스는 모두 본 상태로 시작한다. 여기서는 처음 온 브라우저로 되돌린다.
beforeEach(() => localStorage.clear())
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const EVENTS: Readonly<Record<TipKind, ServerEvent>> = {
  fight: S['combat:attacked'],
  tell: S['chat:told'],
  mail: S['mail:waiting'],
  item: S['item:got'],
  train: statsEvent(makeStats({ level: 1, experience: 128 })),
}
const KINDS = Object.keys(EVENTS) as TipKind[]

function renderEntered({ strict = false } = {}) {
  const sockets: SocketLike[] = []
  const socketFactory = () => {
    const socket = makeFakeSocket()
    sockets.push(socket)
    return socket
  }
  const app = <App socketFactory={socketFactory} />
  const view = render(strict ? <StrictMode>{app}</StrictMode> : app)
  const latest = () => sockets.at(-1)!
  driveToEntered(latest())
  return { user: userEvent.setup(), latest, unmount: view.unmount }
}

/** 여러 이벤트를 화면을 다시 그리기 전에 한꺼번에 받는다. */
const emitTogether = (socket: SocketLike, events: readonly ServerEvent[]) =>
  act(() => {
    for (const event of events) {
      socket.onmessage?.(new MessageEvent('message', { data: JSON.stringify(event) }))
    }
  })

const gameLog = () => screen.getByRole('log', { name: '기록' })
const rowTexts = () =>
  within(gameLog())
    .queryAllByRole('listitem')
    .map((row) => row.textContent ?? '')
const tipTexts = () => rowTexts().filter((text) => text.startsWith('도움 '))
const tipText = (kind: TipKind) => `도움 ${TIPS[kind].text}`
const selectTab = (user: ReturnType<typeof userEvent.setup>, name: string) =>
  user.click(screen.getByRole('button', { name }))

describe('App 처음 생긴 일의 안내', () => {
  it.each(KINDS)('%s: 그 일이 처음 생기면 로그의 끝에 한 줄이 나온다', (kind) => {
    const { latest } = renderEntered()
    emit(latest(), S['chat:said'])
    expect(tipTexts()).toEqual([])

    emit(latest(), EVENTS[kind])

    expect(rowTexts().at(-1)).toBe(tipText(kind))
    expect(tipTexts()).toHaveLength(1)
    emit(latest(), EVENTS[kind])
    expect(tipTexts()).toHaveLength(1)
  })

  it('그 일의 줄 바로 뒤에 있고, 뒤에 온 줄보다 앞에 남는다', () => {
    const { latest } = renderEntered()
    emit(latest(), EVENTS.item)
    emit(latest(), S['chat:said'])

    const texts = rowTexts()
    const index = texts.indexOf(tipText('item'))
    expect(texts[index - 1]).toMatch(/^물건 /)
    expect(index).toBe(texts.length - 2)
  })

  it('전체 탭에는 모두, 다른 탭에는 그 탭의 안내만 보인다', async () => {
    const { user, latest } = renderEntered()
    for (const kind of KINDS) emit(latest(), EVENTS[kind])
    expect(tipTexts()).toEqual(KINDS.map(tipText))

    await selectTab(user, '전투')
    expect(tipTexts()).toEqual([tipText('fight')])
    await selectTab(user, '대화')
    expect(tipTexts()).toEqual([tipText('tell')])
  })

  it.each([false, true])('한꺼번에 와도 종류마다 한 줄이다(StrictMode: %s)', (strict) => {
    const { latest } = renderEntered({ strict })

    emitTogether(
      latest(),
      [...KINDS, ...KINDS].map((kind) => EVENTS[kind]),
    )

    expect(tipTexts()).toEqual(KINDS.map(tipText))
    expect(JSON.parse(localStorage.getItem('muhan:firstTimeTips:seen:v1') ?? '')).toEqual(KINDS)
  })

  it('다시 마운트해도 본 안내는 나오지 않고 보지 않은 것은 나온다', () => {
    const { latest, unmount } = renderEntered()
    emit(latest(), EVENTS.fight)
    unmount()

    const next = renderEntered()
    emit(next.latest(), EVENTS.fight)
    emit(next.latest(), EVENTS.mail)

    expect(tipTexts()).toEqual([tipText('mail')])
  })

  it('저장하지 못해도 재접속한 뒤에 다시 나오지 않는다', async () => {
    const { user, latest } = renderEntered()
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    emit(latest(), EVENTS.fight)
    expect(setItem).toHaveBeenCalledOnce()
    act(() => latest().onclose?.(new CloseEvent('close')))
    await user.click(screen.getByRole('button', { name: '재연결' }))
    driveToResumed(latest())
    emit(latest(), EVENTS.fight)

    expect(tipTexts()).toEqual([tipText('fight')])
  })

  it('기록이 상한에 찬 뒤에 처음 생긴 일에도 나온다', () => {
    const { latest } = renderEntered()
    emitTogether(
      latest(),
      Array.from({ length: EVENT_LOG_LIMIT + 1 }, () => S['chat:said']),
    )

    emit(latest(), EVENTS.mail)

    expect(rowTexts().at(-1)).toBe(tipText('mail'))
  })

  it('이야기 채널을 끈 동안 온 이야기는 세지 않고, 켠 뒤에 온 이야기에서 나온다', async () => {
    const { user, latest } = renderEntered()
    openExtraInputs()
    const tellBox = within(screen.getByRole('group', { name: '채널 표시' })).getByRole('checkbox', {
      name: '이야기',
    })
    await user.click(tellBox)
    emit(latest(), EVENTS.tell)
    expect(tipTexts()).toEqual([])
    await user.click(tellBox)
    expect(tipTexts()).toEqual([])

    emit(latest(), EVENTS.tell)
    expect(tipTexts()).toEqual([tipText('tell')])

    // 나온 안내는 채널을 꺼도 남는다.
    await user.click(tellBox)
    expect(tipTexts()).toEqual([tipText('tell')])
  })

  it('처음 들어온 사람의 안내를 닫았어도 나온다', () => {
    localStorage.setItem(FIRST_STEPS_DISMISSED.name, FIRST_STEPS_DISMISSED.value)
    const { latest } = renderEntered()
    expect(screen.queryByRole('region', { name: '처음 오셨나요?' })).toBeNull()

    emit(latest(), EVENTS.fight)

    expect(tipTexts()).toEqual([tipText('fight')])
  })
})

describe('App 처음 생긴 일의 안내 — 터치 배치', () => {
  const touchTipText = (kind: TipKind) => `도움 ${TIPS[kind].touchText}`

  /** 좁은 화면에서 다섯 일이 차례로 생긴다. */
  function renderPhone({ coarse }: { coarse: boolean }) {
    const viewport = stubViewport(PHONE, { coarse })
    const { user, latest } = renderEntered()
    for (const kind of KINDS) emit(latest(), EVENTS[kind])
    return { ...viewport, user, latest }
  }

  it('버튼으로 하는 법을 적는다', () => {
    renderPhone({ coarse: true })

    expect(tipTexts()).toEqual(KINDS.map(touchTipText))
  })

  it('안내에 적은 버튼이 실제로 있다', async () => {
    const { user, latest } = renderPhone({ coarse: true })
    emit(
      latest(),
      inventorySnapshotEvent('entry', [
        makeItemView({ id: 'a1', name: '가죽갑옷', equipVerb: 'wear' }),
        makeItemView({ id: 'w1', name: '단검', equipVerb: 'wield' }),
      ]),
    )
    // `수련`은 직업에 맞는 수련장에서만, `편지받기`는 우체국에서만 나온다.
    emit(latest(), roomEvent(makeRoom({ trainingClass: makeStats().class, services: ['post'] })))
    const quoted = (element: HTMLElement) => `'${element.textContent}'`

    expect(TIPS.fight.touchText).toContain(quoted(button('도망')))
    expect(TIPS.train.touchText).toContain(quoted(button('수련')))
    expect(TIPS.tell.touchText).toContain(quoted(button('입력')))
    expect(TIPS.mail.touchText).toContain(quoted(button('편지받기')))
    expect(TIPS.item.touchText).toContain(quoted(menuButton()))
    const carried = menuItem('소지품')
    expect(TIPS.item.touchText).toContain(quoted(carried))
    await user.click(carried)
    for (const name of ['입어', '무장']) {
      expect(TIPS.item.touchText).toContain(quoted(button(name)))
    }
  })

  it('나온 안내는 터치 배치가 아니게 되어도 글과 수가 그대로다', () => {
    const { setCoarse } = renderPhone({ coarse: true })
    expect(button('입력')).toBeInTheDocument()

    setCoarse(false)

    expect(queryButton('입력')).toBeNull()
    expect(tipTexts()).toEqual(KINDS.map(touchTipText))
  })

  it('마우스로 쓰는 좁은 창에서는 명령을 치는 법을 적는다', () => {
    renderPhone({ coarse: false })

    expect(tipTexts()).toEqual(KINDS.map(tipText))
  })
})
