import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { App } from './App'
import { driveToEntered, emit, makeFakeSocket } from './test/appHarness.testutil'
import { noticeTexts } from './test/noticeRows.testutil'
import { makeRoom, roomEvent } from './test/roomFixtures.testutil'
import { stubViewport } from './test/viewport.testutil'
import type { SocketLike } from './transport/wsClient'

// 받은 편지의 `답장 쓰기`(web-client-letter-table 스펙 §3.2) — 나가는 프레임, 로그에 남는 명령, 못 쓰는 때.

const letter = (sender: string) => ({ id: `l-${sender}`, sender, sentAt: 0, lines: ['안녕'] })
const LETTERS = { type: 'mail:letters', letters: [letter('철수'), letter('나래')] }
const OFFICE = 1
const ELSEWHERE = 2

beforeEach(() => {
  stubViewport(1440)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function renderInOffice(...events: readonly unknown[]) {
  const user = userEvent.setup()
  const send = vi.fn<(data: string) => void>()
  const socket: SocketLike = { ...makeFakeSocket(), send }
  render(<App socketFactory={() => socket} />)
  driveToEntered(socket)
  const enter = (roomId: number) => emit(socket, roomEvent(makeRoom({ roomId })))
  enter(OFFICE)
  for (const event of events) emit(socket, event)
  send.mockClear()
  const frames = () => send.mock.calls.map(([data]) => JSON.parse(data) as unknown)
  return { user, socket, enter, frames }
}

const gameLog = () => screen.getByRole('log', { name: '기록' })
const replies = () => within(gameLog()).getAllByRole('button', { name: /에게 답장 쓰기$/ })
const reply = (sender: string) =>
  within(gameLog()).getByRole('button', { name: `${sender}에게 답장 쓰기` })
const commandTexts = () =>
  [...gameLog().querySelectorAll('[data-command] code')].map((code) => code.textContent)

const COMPOSE = { type: 'mail:compose', recipient: '나래' }

describe('App 답장 쓰기', () => {
  it('누른 편지의 보낸 사람에게 한 번 보내고 명령을 로그에 남긴 뒤, 허락이 오면 칸이 열린다', async () => {
    const { user, socket, frames } = renderInOffice(LETTERS)

    await user.dblClick(reply('나래'))

    expect(frames()).toEqual([COMPOSE])
    expect(commandTexts()).toEqual(['나래 편지보내기'])

    emit(socket, { type: 'mail:composing', recipient: '나래' })
    expect(screen.getByText('나래에게 편지를 쓰는 중')).toBeInTheDocument()
  })

  it('Enter로 누르면 열린 칸이 초점을 받고, 그만두면 입력줄로 간다', async () => {
    const { user, socket, frames } = renderInOffice(LETTERS)
    act(() => reply('나래').focus())

    await user.keyboard('{Enter}')
    expect(frames()).toEqual([COMPOSE])
    emit(socket, { type: 'mail:composing', recipient: '나래' })
    expect(screen.getByRole('textbox', { name: '내용' })).toHaveFocus()

    act(() => screen.getByRole('button', { name: '그만두기' }).focus())
    await user.keyboard('{Enter}')
    expect(screen.getByRole('textbox', { name: '명령' })).toHaveFocus()
  })

  it('서버가 거부하면 로그에 보이고 칸은 열리지 않는다', async () => {
    const { user, socket } = renderInOffice(LETTERS)
    await user.click(reply('나래'))

    emit(socket, { type: 'error', code: 'rule_rejected', message: '그런 사람은 없습니다.' })

    expect(noticeTexts()).toEqual(['그런 사람은 없습니다.'])
    expect(screen.queryByText(/편지를 쓰는 중/)).toBeNull()
  })

  it('다른 방에서는 듣지 않고, 돌아오면 다시 보낸다', async () => {
    const { user, enter, frames } = renderInOffice(LETTERS)

    enter(ELSEWHERE)
    for (const each of replies()) {
      expect(each).toHaveAttribute('aria-disabled', 'true')
      expect(each).toBeEnabled()
      expect(each.tabIndex).toBe(-1)
    }
    await user.click(reply('나래'))
    act(() => reply('나래').focus())
    await user.keyboard('{Enter}')
    expect(frames()).toEqual([])
    expect(commandTexts()).toEqual([])

    enter(OFFICE)
    expect(reply('나래')).not.toHaveAttribute('aria-disabled')
    expect(reply('나래').tabIndex).toBe(0)
    await user.click(reply('나래'))
    expect(frames()).toEqual([COMPOSE])
  })

  it('글을 쓰는 중에는 disabled다', () => {
    const { socket, frames } = renderInOffice(LETTERS)
    emit(socket, { type: 'mail:composing', recipient: '철수' })

    for (const each of replies()) {
      expect(each).toBeDisabled()
      expect(each).not.toHaveAttribute('aria-disabled')
      fireEvent.click(each)
    }
    expect(frames()).toEqual([])
  })

  it('연결이 끊기면 disabled다', () => {
    const { socket, frames } = renderInOffice(LETTERS)
    act(() => socket.onclose?.(new CloseEvent('close')))

    for (const each of replies()) {
      expect(each).toBeDisabled()
      expect(each).not.toHaveAttribute('aria-disabled')
      fireEvent.click(each)
    }
    expect(frames()).toEqual([])
  })

  it('앞선 묶음의 버튼은 Tab으로 가지 않지만 누르면 보낸다', async () => {
    const { user, frames } = renderInOffice(LETTERS, LETTERS)
    expect(replies().map(({ tabIndex }) => tabIndex)).toEqual([-1, -1, 0, 0])

    await user.click(replies()[1] as HTMLElement)

    expect(frames()).toEqual([COMPOSE])
  })

  it('다른 방에서 편지를 또 받고 돌아오면 이 방의 묶음에만 Tab으로 간다', () => {
    const { socket, enter } = renderInOffice(LETTERS)
    enter(ELSEWHERE)
    emit(socket, LETTERS)
    expect(replies().map(({ tabIndex }) => tabIndex)).toEqual([-1, -1, 0, 0])

    enter(OFFICE)
    expect(replies().map(({ tabIndex }) => tabIndex)).toEqual([0, 0, -1, -1])
  })
})
