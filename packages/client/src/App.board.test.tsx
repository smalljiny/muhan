import { act, configure, getConfig, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AliasEntry } from 'shared/protocol'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Mock } from 'vitest'

import { App } from './App'
import { driveToEntered, emit, makeFakeSocket } from './test/appHarness.testutil'
import type { SocketLike } from './transport/wsClient'

// App 게시판 글쓰기 배선(room-bulletin-boards 계획 Story 9 T9.2, 스펙 §3.6) — 쓰기 허락 뒤 입력란 줄은 명령 해석·
// 줄임말 펼치기·명령 대기열을 거치지 않고 composer 게시판 갈래로 모이며, `.`에서 board:post 하나로 나간다.

const COMPOSING = { type: 'board:composing' }
// board.c:258·281
const CANCELLED = '게시물 작성을 취소합니다.'

function renderEntered(entries: AliasEntry[] = []) {
  const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) })
  const send = vi.fn<(data: string) => void>()
  const socket: SocketLike = { ...makeFakeSocket(), send }
  render(<App socketFactory={() => socket} />)
  driveToEntered(socket)
  emit(socket, { type: 'alias:table', reason: 'sync', entries })
  send.mockClear()
  return { user, send, socket }
}

function sentFrames(send: Mock<(data: string) => void>): unknown[] {
  return send.mock.calls.map((call) => JSON.parse(call[0]) as unknown)
}

const input = () => screen.getByLabelText('명령')

const advance = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms)
  })

// App.mail.test.tsx와 같은 이유로 가짜 시계 동안 RTL asyncWrapper의 실제 setTimeout(0) 대기를 뺀다.
const defaultAsyncWrapper = getConfig().asyncWrapper

beforeEach(() => {
  vi.useFakeTimers()
  configure({ asyncWrapper: async (cb: () => Promise<unknown>) => cb() })
})

afterEach(() => {
  configure({ asyncWrapper: defaultAsyncWrapper })
  vi.useRealTimers()
})

describe('App 게시판 글쓰기', () => {
  it('쓰기 허락 뒤 제목·줄을 모아 `.`에서 board:post 하나로 보내고 명령 해석으로 돌아온다', async () => {
    const { user, send, socket } = renderEntered()

    await user.type(input(), '써{Enter}')
    expect(sentFrames(send)).toEqual([{ type: 'board:compose' }])
    send.mockClear()

    emit(socket, COMPOSING)
    expect(input()).toHaveAttribute('placeholder', '제목: ')
    expect(screen.getByText('게시물 제목을 쓰는 중')).toBeInTheDocument()

    await user.type(input(), '공지{Enter}')
    expect(input()).toHaveAttribute('placeholder', '  1: ')
    expect(screen.getByRole('alert')).toHaveTextContent(
      '게시물을 작성합니다. 끝내시려면 행의 처음에 [.]을 입력하십시요.',
    )
    expect(screen.getByRole('alert')).toHaveTextContent(
      '중간에 취소하시려면 행의 처음에 [!!]를 입력하십시요.',
    )

    await user.type(input(), '안녕{Enter}')
    await user.type(input(), '사과 버려{Enter}')
    expect(input()).toHaveAttribute('placeholder', '  3: ')
    expect(send).not.toHaveBeenCalled()
    expect(screen.getByText('게시물을 쓰는 중 (2/100줄)')).toBeInTheDocument()

    await user.type(input(), '.{Enter}')
    expect(sentFrames(send)).toEqual([
      { type: 'board:post', title: '공지', lines: ['안녕', '사과 버려'] },
    ])
    expect(input()).not.toHaveAttribute('placeholder', '  3: ')
    send.mockClear()

    await user.type(input(), '사과 버려{Enter}')
    expect(sentFrames(send)).toEqual([{ type: 'item:drop', target: '사과' }])
  })

  it('쓰는 중 줄임말 이름과 같은 줄은 펼치지 않고 대기열도 거치지 않는다', async () => {
    const { user, send, socket } = renderEntered([{ name: 'ㅁ', body: '사과 버려;배 버려' }])
    emit(socket, COMPOSING)

    await user.type(input(), '공지{Enter}')
    await user.type(input(), 'ㅁ{Enter}')
    advance(1000)
    expect(send).not.toHaveBeenCalled()

    await user.type(input(), '.{Enter}')
    expect(sentFrames(send)).toEqual([{ type: 'board:post', title: '공지', lines: ['ㅁ'] }])
  })

  it('본문 중 `!!`로 시작하는 줄은 작성을 취소하고 아무것도 보내지 않는다', async () => {
    const { user, send, socket } = renderEntered()
    emit(socket, COMPOSING)

    await user.type(input(), '공지{Enter}')
    await user.type(input(), '안녕{Enter}')
    await user.type(input(), '!!{Enter}')

    expect(send).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent(CANCELLED)
    expect(screen.queryByText(/게시물을 쓰는 중/)).not.toBeInTheDocument()

    await user.type(input(), '사과 버려{Enter}')
    expect(sentFrames(send)).toEqual([{ type: 'item:drop', target: '사과' }])
  })

  it('빈 제목은 작성을 취소한다', async () => {
    const { user, send, socket } = renderEntered()
    emit(socket, COMPOSING)

    await user.type(input(), '{Enter}')

    expect(send).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent(CANCELLED)
    expect(input()).not.toHaveAttribute('placeholder', '제목: ')
  })
})
