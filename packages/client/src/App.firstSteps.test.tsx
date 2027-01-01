import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { App } from './App'
import { driveToEntered, driveToResumed, emit, makeFakeSocket } from './test/appHarness.testutil'
import { menuButton, menuItem, type MenuItemName } from './test/gameMenu.testutil'
import { button, PHONE } from './test/phoneKeyboard.testutil'
import { makeCreatures, makeRoom, roomEvent } from './test/roomFixtures.testutil'
import { stubViewport } from './test/viewport.testutil'
import { EVENT_LOG_LIMIT, type SocketLike } from './transport/wsClient'

// 처음 들어온 사람의 안내(docs/specs/transport-shell.md 「처음 들어온 사람의 안내」) — 처음 보이고, 닫으면 다시 나오지 않는지 본다.

// 공용 하네스는 닫은 상태로 시작한다. 여기서는 처음 온 브라우저로 되돌린다.
beforeEach(() => localStorage.clear())
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function renderEntered() {
  const sockets: SocketLike[] = []
  const view = render(
    <App
      socketFactory={() => {
        const socket = makeFakeSocket()
        sockets.push(socket)
        return socket
      }}
    />,
  )
  const latest = () => sockets.at(-1)!
  driveToEntered(latest())
  return { user: userEvent.setup(), latest, unmount: view.unmount }
}

const gameLog = () => screen.getByRole('log', { name: '기록' })
const steps = () => screen.queryByRole('region', { name: '처음 오셨나요?' })
const dismissButton = () => screen.getByRole('button', { name: '다시 보지 않기' })
const disconnect = (socket: SocketLike) => act(() => socket.onclose?.(new CloseEvent('close')))

describe('App 처음 들어온 사람의 안내', () => {
  it('닫은 적이 없으면 기본 명령 다섯 줄이 로그에 보인다', () => {
    renderEntered()

    expect(gameLog()).toContainElement(steps())
    expect(within(gameLog()).getAllByRole('term')).toHaveLength(5)
  })

  it('저장한 값이 깨졌으면 보인다', () => {
    localStorage.setItem('muhan:firstSteps:dismissed:v1', '{')
    renderEntered()
    expect(steps()).toBeInTheDocument()
  })

  it('닫으면 바로 사라지고 초점이 로그로 가며, 다시 마운트해도 나오지 않는다', async () => {
    const { user, unmount } = renderEntered()

    await user.click(dismissButton())
    expect(steps()).toBeNull()
    expect(gameLog()).toHaveFocus()

    unmount()
    renderEntered()
    expect(gameLog()).toBeInTheDocument()
    expect(steps()).toBeNull()
  })

  it('저장하지 못해도 재접속한 뒤에 나오지 않는다', async () => {
    const { user, latest } = renderEntered()
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    await user.click(dismissButton())
    expect(setItem).toHaveBeenCalledOnce()
    const before = gameLog()

    disconnect(latest())
    await user.click(screen.getByRole('button', { name: '재연결' }))
    driveToResumed(latest())

    expect(gameLog()).not.toBe(before)
    expect(steps()).toBeNull()
  })

  it('기록이 상한을 넘어도 첫 항목으로 남는다', () => {
    const { latest } = renderEntered()

    for (let i = 0; i <= EVENT_LOG_LIMIT; i++) emit(latest(), { type: 'mail:waiting' })

    const items = within(gameLog()).getAllByRole('listitem')
    expect(items).toHaveLength(EVENT_LOG_LIMIT + 1)
    expect(items[0]).toContainElement(steps())
  })

  it('연결이 끊겨도 닫을 수 있다', async () => {
    const { user, latest } = renderEntered()
    disconnect(latest())

    await user.click(dismissButton())

    expect(steps()).toBeNull()
  })

  it('글을 쓰는 중에도 닫을 수 있고 쓰던 글이 남는다', async () => {
    const { user, latest } = renderEntered()
    emit(latest(), { type: 'mail:composing', recipient: '철수' })
    await user.type(screen.getByRole('textbox', { name: '내용' }), '안부')

    await user.click(dismissButton())

    expect(steps()).toBeNull()
    expect(screen.getByRole('textbox', { name: '내용' })).toHaveValue('안부')
  })
})

describe('App 처음 들어온 사람의 안내 — 터치 배치', () => {
  const MENU_NAMES: readonly MenuItemName[] = ['지도', '소지품', '도움말']

  /** 늑대가 있는 방에 들어온 좁은 화면. */
  function renderPhone({ coarse }: { coarse: boolean }) {
    const viewport = stubViewport(PHONE, { coarse })
    const entered = renderEntered()
    emit(entered.latest(), roomEvent(makeRoom({ creatures: makeCreatures(['늑대']) })))
    return { ...entered, ...viewport }
  }

  const guide = () => within(screen.getByRole('region', { name: '처음 오셨나요?' }))
  const guideLabels = () =>
    guide()
      .getAllByRole('term')
      .map((term) => term.textContent)
  const expectTypedGuide = () =>
    expect(guideLabels()).toEqual(['봐', '동 서 남 북', '늑대 공격', '안녕하세요 말', '도움말'])
  const expectTouchGuide = () =>
    expect(guideLabels()).toEqual(['봐', '동 서 남 북', '늑대›', '입력', '메뉴'])

  it('안내의 앞 칸에 적힌 글자가 실제 버튼에 있다', () => {
    renderPhone({ coarse: true })

    expect(guideLabels()).toEqual(
      expect.arrayContaining([
        button('봐').textContent,
        button('늑대').textContent,
        button('입력').textContent,
        menuButton().textContent,
      ]),
    )
    expectTouchGuide()
  })

  it('안내의 마지막 줄에 적힌 이름이 `메뉴` 안에 있다', () => {
    renderPhone({ coarse: true })

    const last = guide().getAllByRole('definition').at(-1)?.textContent ?? ''
    expect(last.replace(/을 엽니다$/, '').split(', ')).toEqual(MENU_NAMES)
    for (const name of MENU_NAMES) expect(menuItem(name)).toBeInTheDocument()
  })

  it('터치 배치인지가 바뀌면 글도 바로 바뀐다', () => {
    const { setCoarse } = renderPhone({ coarse: true })
    expectTouchGuide()

    setCoarse(false)
    expectTypedGuide()

    setCoarse(true)
    expectTouchGuide()
  })

  it('마우스로 쓰는 좁은 창에서는 칠 글을 적는다', () => {
    renderPhone({ coarse: false })

    expectTypedGuide()
  })

  it('터치 배치에서 닫은 안내는 터치 배치가 아니게 되어도 나오지 않는다', async () => {
    const { user, setCoarse } = renderPhone({ coarse: true })
    await user.click(dismissButton())

    setCoarse(false)

    expect(gameLog()).toBeInTheDocument()
    expect(steps()).toBeNull()
  })
})
