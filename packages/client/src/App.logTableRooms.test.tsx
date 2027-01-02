import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { App } from './App'
import { boardArticleTable, boardListingTable, shopTable } from './components/logTable'
import { driveToEntered, emit, makeFakeSocket } from './test/appHarness.testutil'
import { makeRoom, roomEvent } from './test/roomFixtures.testutil'
import { stubViewport } from './test/viewport.testutil'
import type { SocketLike } from './transport/wsClient'

// 다른 방에서 받은 표(docs/specs/transport-shell.md 「로그 안의 표」) — 방을 옮기면 앞선 표의 버튼이 듣지 않고, 돌아오면
// 다시 듣는지 본다. 표마다 방을 정하는 규칙은 gameLogRows.tableRooms.test.ts가 본다.

// 표의 내용은 그릴 때마다 한 번 만든다. 부른 횟수로 다시 그렸는지 본다.
vi.mock('./components/logTable', { spy: true })

const entry = (number: number, title: string) => ({
  number,
  author: '철수',
  postedAt: 0,
  lineCount: 1,
  readnum: 0,
  title,
})
const LISTING = { type: 'board:listing', entries: [entry(12, '공지'), entry(11, '인사')] }
const ARTICLE = { type: 'board:article', ...entry(12, '공지'), lines: ['안녕'] }
const SHOP = {
  type: 'shop:list',
  items: [
    { name: '단검', price: 30, kind: null },
    { name: '30 백금 조각들', price: 10, kind: null },
  ],
}
const HERE = 1
const ELSEWHERE = 2

beforeEach(() => {
  stubViewport(1440)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function renderInRoom(...tables: readonly unknown[]) {
  const user = userEvent.setup()
  const send = vi.fn<(data: string) => void>()
  const socket: SocketLike = { ...makeFakeSocket(), send }
  render(<App socketFactory={() => socket} />)
  driveToEntered(socket)
  const enter = (roomId: number) => emit(socket, roomEvent(makeRoom({ roomId })))
  enter(HERE)
  for (const table of tables) emit(socket, table)
  send.mockClear()
  const frames = () => send.mock.calls.map(([data]) => JSON.parse(data) as unknown)
  return { user, socket, enter, frames }
}

const input = () => screen.getByRole('textbox', { name: '명령' })
const gameLog = () => screen.getByRole('log', { name: '기록' })
const button = (name: string | RegExp) => within(gameLog()).getByRole('button', { name })
const buttons = () => within(gameLog()).getAllByRole('button')
const regions = (name: string) => within(gameLog()).getAllByRole('region', { name })
const tabStops = (region: HTMLElement | undefined) =>
  region === undefined
    ? []
    : within(region)
        .getAllByRole<HTMLButtonElement>('button')
        .map(({ tabIndex }) => tabIndex)
const commandTexts = () =>
  [...gameLog().querySelectorAll('[data-command] code')].map((code) => code.textContent)

const COMMANDS: readonly [string, string | RegExp, string][] = [
  ['글 목록의 줄', /^12\s+공지/, '12 읽어'],
  ['`써`', '써', '써'],
  ['다음 글', '11 읽어', '11 읽어'],
  ['`게시판`', '게시판', '게시판'],
]
const DAGGER = /^단검 /

describe('App 다른 방의 표 누르기', () => {
  it.each(COMMANDS)(
    '%s: 다른 방에서는 보내지 않고, 돌아오면 다시 보낸다',
    async (_name, name, text) => {
      const { user, enter, frames } = renderInRoom(LISTING, ARTICLE)
      fireEvent.change(input(), { target: { value: '쓰던 글' } })

      enter(ELSEWHERE)
      expect(button(name)).toHaveAttribute('aria-disabled', 'true')
      await user.click(button(name))
      act(() => button(name).focus())
      await user.keyboard('{Enter}')
      await user.keyboard(' ')
      expect(frames()).toEqual([])
      expect(commandTexts()).toEqual([])
      expect(input()).toHaveValue('쓰던 글')

      enter(HERE)
      expect(button(name)).not.toHaveAttribute('aria-disabled')
      await user.click(button(name))
      expect(frames()).toHaveLength(1)
      expect(commandTexts()).toEqual([text])
      expect(input()).toHaveValue('쓰던 글')
    },
  )

  it('품목의 줄: 다른 방에서는 입력줄을 바꾸지 않고, 돌아오면 다시 채운다', async () => {
    const { user, enter, frames } = renderInRoom(SHOP)
    fireEvent.change(input(), { target: { value: '쓰던 글' } })

    enter(ELSEWHERE)
    expect(button(DAGGER)).toHaveAttribute('aria-disabled', 'true')
    await user.click(button(DAGGER))
    expect(input()).toHaveValue('쓰던 글')
    expect(input()).not.toHaveFocus()
    expect(within(gameLog()).queryAllByRole('button', { pressed: true })).toEqual([])
    expect(screen.queryByRole('button', { name: '사' })).toBeNull()

    act(() => button(DAGGER).focus())
    for (const key of ['{Enter}', ' ']) {
      await user.keyboard(key)
      expect(input()).toHaveValue('쓰던 글')
      expect(button(DAGGER)).toHaveFocus()
      expect(within(gameLog()).queryAllByRole('button', { pressed: true })).toEqual([])
      expect(screen.queryByRole('button', { name: '사' })).toBeNull()
    }

    enter(HERE)
    await user.click(button(DAGGER))
    expect(input()).toHaveValue('단검 ')
    expect(button(DAGGER)).toHaveAttribute('aria-pressed', 'true')
    expect(frames()).toEqual([])
  })

  it('다른 방의 버튼은 로그를 바닥으로 내리지 않는다', () => {
    const { enter } = renderInRoom(LISTING)
    enter(ELSEWHERE)
    const log = gameLog()
    Object.defineProperty(log, 'scrollHeight', { configurable: true, value: 300 })
    log.scrollTop = 20

    fireEvent.click(button('써'))

    expect(log.scrollTop).toBe(20)
  })
})

describe('App 다른 방의 표와 초점', () => {
  it.each([DAGGER, ...COMMANDS.map(([, name]) => name)])(
    '버튼 %s: 초점을 둔 채 방이 바뀌고 돌아와도 초점이 남는다',
    (name) => {
      const { enter } = renderInRoom(SHOP, LISTING, ARTICLE)
      const focused = button(name)
      act(() => focused.focus())

      enter(ELSEWHERE)
      expect(button(name)).toBe(focused)
      expect(focused).toHaveFocus()
      expect(focused).toBeEnabled()

      enter(HERE)
      expect(focused).toHaveFocus()
    },
  )

  it('다른 방의 표에는 Tab으로 가지 않는다', async () => {
    const { user, enter } = renderInRoom(SHOP, LISTING, ARTICLE)
    act(() => gameLog().focus())
    await user.tab()
    expect(button(DAGGER)).toHaveFocus()

    enter(ELSEWHERE)
    expect(buttons().map(({ tabIndex }) => tabIndex)).toEqual(buttons().map(() => -1))
    act(() => gameLog().focus())
    await user.tab()
    expect(gameLog()).not.toContainElement(document.activeElement as HTMLElement)
  })

  it('다른 방에서 같은 종류의 표를 받고 돌아오면 이 방의 가장 최근 표에만 Tab으로 간다', () => {
    const { socket, enter } = renderInRoom(LISTING, LISTING)
    enter(ELSEWHERE)
    emit(socket, LISTING)
    expect(regions('게시판').map(tabStops)).toEqual([
      [-1, -1, -1],
      [-1, -1, -1],
      [0, 0, 0],
    ])

    enter(HERE)
    expect(regions('게시판').map(tabStops)).toEqual([
      [-1, -1, -1],
      [0, 0, 0],
      [-1, -1, -1],
    ])
    expect(
      regions('게시판').map((it) => within(it).getByText('써').getAttribute('aria-disabled')),
    ).toEqual([null, null, 'true'])
  })
})

describe('App 다른 방의 목록과 다음 글', () => {
  it('다른 방의 목록만 있는 글에는 다음 글 버튼이 없다', () => {
    const { socket, enter } = renderInRoom(LISTING)
    enter(ELSEWHERE)
    emit(socket, ARTICLE)

    expect(within(gameLog()).queryByRole('button', { name: '11 읽어' })).toBeNull()
    expect(button('게시판')).not.toHaveAttribute('aria-disabled')
  })
})

describe('App 다른 방의 표와 못 쓰는 때', () => {
  const isUncallable = (it: HTMLElement) => it.textContent?.startsWith('30 백금') === true
  const callable = () => buttons().filter((it) => !isUncallable(it))

  it('지금 방의 표는 disabled도 aria-disabled도 아니고, 다른 방의 표는 aria-disabled만이다', () => {
    const { enter } = renderInRoom(SHOP, LISTING, ARTICLE)
    expect(callable()).toHaveLength(6)
    for (const each of buttons()) expect(each).not.toHaveAttribute('aria-disabled')
    for (const each of callable()) expect(each).toBeEnabled()

    enter(ELSEWHERE)
    for (const each of callable()) {
      expect(each).toBeEnabled()
      expect(each).toHaveAttribute('aria-disabled', 'true')
    }
    expect(buttons().find(isUncallable)).toBeDisabled()
  })

  it('글을 쓰는 중에는 전과 같이 disabled다', () => {
    const { socket, enter } = renderInRoom(SHOP, LISTING, ARTICLE)
    emit(socket, { type: 'board:composing' })
    for (const each of buttons()) {
      expect(each).toBeDisabled()
      expect(each).not.toHaveAttribute('aria-disabled')
    }

    enter(ELSEWHERE)
    for (const each of buttons()) expect(each).toBeDisabled()
  })

  it('미연결이면 명령을 보내는 버튼만 전과 같이 disabled다', () => {
    const { socket } = renderInRoom(SHOP, LISTING, ARTICLE)
    act(() => socket.onclose?.(new CloseEvent('close')))

    expect(button(DAGGER)).toBeEnabled()
    for (const [, name] of COMMANDS) expect(button(name)).toBeDisabled()
    for (const each of buttons()) expect(each).not.toHaveAttribute('aria-disabled')
  })
})

describe('App 다른 방의 표 다시 그리기', () => {
  it('방을 옮기면 듣는지가 바뀐 표만 한 번 다시 그린다', () => {
    const { socket, enter } = renderInRoom(SHOP, LISTING)
    enter(ELSEWHERE)
    emit(socket, ARTICLE)
    const draws = () =>
      [shopTable, boardListingTable, boardArticleTable].map((it) => vi.mocked(it).mock.calls.length)
    const [shop = 0, listing = 0, article = 0] = draws()

    // 앞선 두 표는 이미 듣지 않으므로 셋째 방으로 가도 그대로다.
    enter(3)

    expect(draws()).toEqual([shop, listing, article + 1])
  })
})
