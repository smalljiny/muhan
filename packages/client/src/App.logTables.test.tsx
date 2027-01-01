import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { App } from './App'
import { boardArticleTable, boardListingTable, shopTable } from './components/logTable'
import { driveToEntered, emit, makeFakeSocket } from './test/appHarness.testutil'
import { makeStats, statsEvent } from './test/statsFixtures.testutil'
import { stubViewport } from './test/viewport.testutil'
import type { SocketLike } from './transport/wsClient'

// 로그 안의 표에서 누르기(web-client-log-tables 스펙 §3.3) — 글 목록과 글의 버튼이 같은 글을 친 것과 같은지,
// 언제 못 쓰는지 본다. 표의 구조와 다시 그리기는 GameLog.table.test.tsx가 본다.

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
    { name: '보검', price: 80, kind: null },
  ],
}

beforeEach(() => {
  stubViewport(1440)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function renderAtBoard() {
  const user = userEvent.setup()
  const send = vi.fn<(data: string) => void>()
  const socket: SocketLike = { ...makeFakeSocket(), send }
  render(<App socketFactory={() => socket} />)
  driveToEntered(socket)
  emit(socket, LISTING)
  emit(socket, ARTICLE)
  send.mockClear()
  const frames = () => send.mock.calls.map(([data]) => JSON.parse(data) as unknown)
  return { user, socket, frames }
}

const input = () => screen.getByRole('textbox', { name: '명령' })
const gameLog = () => screen.getByRole('log', { name: '기록' })
const button = (name: string | RegExp) => within(gameLog()).getByRole('button', { name })
const commandTexts = () =>
  [...gameLog().querySelectorAll('[data-command] code')].map((code) => code.textContent)
const write = (text: string) => fireEvent.change(input(), { target: { value: text } })

/** 같은 화면에서 한 일이 남긴 프레임과 명령 줄. */
async function traceOf(run: (user: ReturnType<typeof renderAtBoard>['user']) => Promise<void>) {
  const { user, frames } = renderAtBoard()
  await run(user)
  const trace = { frames: frames(), commands: commandTexts() }
  cleanup()
  return trace
}

describe('App 표의 버튼', () => {
  it.each([
    ['글 목록의 줄', /^12\s+공지/, '12 읽어'],
    ['`써`', '써', '써'],
    ['다음 글', '11 읽어', '11 읽어'],
    ['`게시판`', '게시판', '게시판'],
  ])('%s을(를) 누르면 친 것과 같고 쓰던 글이 남는다', async (_name, name, text) => {
    const typed = await traceOf((user) => user.type(input(), `${text}{Enter}`))
    expect(typed.frames).toHaveLength(1)
    expect(typed.commands).toEqual([text])

    const pressed = await traceOf(async (user) => {
      write('쓰던 글')
      await user.click(button(name))
      expect(input()).toHaveValue('쓰던 글')
    })

    expect(pressed).toEqual(typed)
  })

  it('이어진 두 번째 누름은 보내지 않는다', async () => {
    const { user, frames } = renderAtBoard()

    await user.dblClick(button('게시판'))

    expect(frames()).toHaveLength(1)
    expect(commandTexts()).toEqual(['게시판'])
  })

  it('위를 보던 중에 누르면 바닥으로 내려가 명령 줄과 결과를 따라간다', () => {
    const { socket } = renderAtBoard()
    const log = gameLog()
    let scrollTop = 0
    const height = () => log.querySelectorAll('[data-event-type], [data-command]').length * 100
    Object.defineProperty(log, 'scrollHeight', { configurable: true, get: height })
    Object.defineProperty(log, 'clientHeight', { configurable: true, get: () => 50 })
    Object.defineProperty(log, 'scrollTop', {
      configurable: true,
      get: () => scrollTop,
      set: (value: number) => {
        scrollTop = value
      },
    })

    fireEvent.click(button('게시판'))
    expect(commandTexts()).toEqual(['게시판'])
    expect(scrollTop).toBe(height())

    const before = height()
    emit(socket, LISTING)
    expect(height()).toBeGreaterThan(before)
    expect(scrollTop).toBe(height())
  })

  const logButtons = () => within(gameLog()).getAllByRole('button')

  it('글을 쓰는 동안에는 못 쓰고, 다 쓰면 다시 쓴다', async () => {
    const { user, socket, frames } = renderAtBoard()
    expect(logButtons()).toHaveLength(5)
    for (const each of logButtons()) expect(each).toBeEnabled()

    emit(socket, { type: 'board:composing' })
    for (const each of logButtons()) {
      expect(each).toBeDisabled()
      fireEvent.click(each)
    }
    expect(frames()).toEqual([])

    await user.click(screen.getByRole('button', { name: '그만두기' }))
    for (const each of logButtons()) expect(each).toBeEnabled()
  })

  it('연결이 끊기면 못 쓴다', () => {
    const { socket, frames } = renderAtBoard()

    act(() => socket.onclose?.(new CloseEvent('close')))

    expect(logButtons()).toHaveLength(5)
    for (const each of logButtons()) {
      expect(each).toBeDisabled()
      fireEvent.click(each)
    }
    expect(frames()).toEqual([])
  })
})

describe('App 품목 표', () => {
  it('지금 가진 돈을 적고, 바뀌면 고친다', () => {
    const { socket } = renderAtBoard()
    emit(socket, SHOP)
    const shop = () => within(gameLog()).getByRole('region', { name: '상품들' })
    expect(shop()).not.toHaveTextContent('가진 돈')

    emit(socket, statsEvent(makeStats({ gold: 12480 })))
    expect(shop()).toHaveTextContent('가진 돈 12,480냥')

    emit(socket, statsEvent(makeStats({ gold: 50 })))
    expect(shop()).toHaveTextContent('가진 돈 50냥')
  })
})

describe('App 표 다시 그리기', () => {
  it('입력줄에 글자를 쳐도 이미 그린 표를 다시 그리지 않는다', async () => {
    const { user, socket } = renderAtBoard()
    emit(socket, SHOP)
    const draws = () =>
      [shopTable, boardListingTable, boardArticleTable].map((it) => vi.mocked(it).mock.calls.length)
    const before = draws()
    expect(Math.min(...before)).toBeGreaterThan(0)

    await user.type(input(), '단검')

    expect(input()).toHaveValue('단검')
    expect(draws()).toEqual(before)
  })
})
