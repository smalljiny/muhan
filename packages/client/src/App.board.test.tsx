import { act, configure, fireEvent, getConfig, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AliasEntry } from 'shared/protocol'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Mock } from 'vitest'

import { App } from './App'
import { driveToEntered, emit, makeFakeSocket } from './test/appHarness.testutil'
import { noticeTexts } from './test/noticeRows.testutil'
import type { SocketLike } from './transport/wsClient'

// App 게시판 글쓰기 배선(room-bulletin-boards 계획 Story 9 T9.2, web-client-compose-box 스펙 §3) — 쓰기 허락이 오면
// 입력줄 자리에 제목과 글 칸이 열리고, 쓴 글은 명령 해석·줄임말 펼치기·명령 대기열을 거치지 않고 board:post 하나로 나간다.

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
const title = () => screen.getByRole('textbox', { name: '제목' })
const body = () => screen.getByRole('textbox', { name: '내용' })
const closed = () => screen.queryByRole('textbox', { name: '내용' }) === null
const button = (name: string) => screen.getByRole('button', { name })
const log = () => screen.getByRole('log', { name: '기록' })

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
  it('쓰기 허락 뒤 칸에 쓴 제목과 글을 `.`에서 board:post 하나로 보내고 명령 해석으로 돌아온다', async () => {
    const { user, send, socket } = renderEntered()

    await user.type(input(), '써{Enter}')
    expect(sentFrames(send)).toEqual([{ type: 'board:compose' }])
    send.mockClear()

    emit(socket, COMPOSING)
    expect(screen.queryByLabelText('명령')).not.toBeInTheDocument()
    expect(screen.getByText('게시물을 쓰는 중')).toBeInTheDocument()

    await user.type(title(), '공지')
    await user.type(body(), '안녕{Enter}사과 버려')
    expect(send).not.toHaveBeenCalled()
    expect(screen.getByText('2 / 100줄')).toBeInTheDocument()

    await user.type(body(), '{Enter}.{Enter}')
    expect(sentFrames(send)).toEqual([
      { type: 'board:post', title: '공지', lines: ['안녕', '사과 버려'] },
    ])
    expect(closed()).toBe(true)
    send.mockClear()

    await user.type(input(), '사과 버려{Enter}')
    expect(sentFrames(send)).toEqual([{ type: 'item:drop', target: '사과' }])
  })

  it('쓰는 중 줄임말 이름과 같은 줄은 펼치지 않고 대기열도 거치지 않는다', async () => {
    const { user, send, socket } = renderEntered([{ name: 'ㅁ', body: '사과 버려;배 버려' }])
    emit(socket, COMPOSING)

    await user.type(title(), '공지')
    await user.type(body(), 'ㅁ{Enter}')
    advance(1000)
    expect(send).not.toHaveBeenCalled()

    await user.type(body(), '.{Enter}')
    expect(sentFrames(send)).toEqual([{ type: 'board:post', title: '공지', lines: ['ㅁ'] }])
  })

  it('`올리기`로 보낸 프레임은 보인 줄 수와 같고 이어서 눌러도 한 번만 간다', async () => {
    const { user, send, socket } = renderEntered()
    emit(socket, COMPOSING)
    await user.type(title(), ' 공지 ')
    fireEvent.change(body(), { target: { value: `${'가'.repeat(200)}\n\n끝\n` } })
    expect(screen.getByText('4 / 100줄')).toBeInTheDocument()

    const post = button('올리기')
    await user.click(post)
    fireEvent.click(post)

    expect(sentFrames(send)).toEqual([
      {
        type: 'board:post',
        title: ' 공지 ',
        lines: ['가'.repeat(127), '가'.repeat(73), '', '끝'],
      },
    ])
    expect(closed()).toBe(true)
  })

  it('본문 마지막 줄의 `!!`은 보내지 않고 칸을 닫으며 전체 탭에만 알림 한 줄을 남긴다', async () => {
    const { user, send, socket } = renderEntered()
    emit(socket, COMPOSING)

    await user.type(title(), '공지')
    await user.type(body(), '안녕{Enter}!!{Enter}')

    expect(send).not.toHaveBeenCalled()
    expect(closed()).toBe(true)
    // 거절 줄은 없다.
    expect(noticeTexts()).toEqual([CANCELLED])
    expect(screen.getAllByText(CANCELLED)).toHaveLength(1)
    for (const tab of ['전투', '대화']) {
      await user.click(button(tab))
      expect(screen.queryByText(CANCELLED)).not.toBeInTheDocument()
    }

    await user.type(input(), '사과 버려{Enter}')
    expect(sentFrames(send)).toEqual([{ type: 'item:drop', target: '사과' }])
  })

  it('`그만두기`도 `!!`과 같다', async () => {
    const { user, send, socket } = renderEntered()
    emit(socket, COMPOSING)

    await user.click(button('그만두기'))

    expect(send).not.toHaveBeenCalled()
    expect(closed()).toBe(true)
    expect(screen.getAllByText(CANCELLED)).toHaveLength(1)
  })

  it('제목이 비면 버튼도 `.`도 보내지 않고 까닭을 보인다', async () => {
    const { user, send, socket } = renderEntered()
    emit(socket, COMPOSING)
    expect(screen.queryByText('제목을 써야 합니다.')).not.toBeInTheDocument()

    await user.type(body(), '안녕{Enter}.{Enter}')

    expect(send).not.toHaveBeenCalled()
    expect(body()).toHaveValue('안녕\n.')
    expect(screen.getByText('제목을 써야 합니다.')).toBeInTheDocument()
    expect(button('올리기')).toBeDisabled()
    fireEvent.click(button('올리기'))
    expect(send).not.toHaveBeenCalled()
  })

  it('쓰는 중 또 온 쓰기 허락은 제목과 글과 초점을 그대로 둔다', async () => {
    const { user, socket } = renderEntered()
    emit(socket, COMPOSING)
    await user.type(title(), '공지')
    await user.type(body(), '안녕')

    emit(socket, COMPOSING)

    expect(title()).toHaveValue('공지')
    expect(body()).toHaveValue('안녕')
    expect(body()).toHaveFocus()
  })

  it.each(['그만두기', '올리기'])(
    '쓰는 중 허락이 또 왔어도 `%s` 뒤의 허락은 빈 칸을 새로 연다',
    async (finish) => {
      const { user, socket } = renderEntered()
      emit(socket, COMPOSING)
      await user.type(title(), '공지')
      await user.type(body(), '안녕')
      emit(socket, COMPOSING)
      await user.click(button(finish))
      expect(closed()).toBe(true)

      emit(socket, COMPOSING)

      expect(title()).toHaveValue('')
      expect(body()).toHaveValue('')
    },
  )

  it('쓰기 허락은 `제목: ` 줄도 거절 줄도 남기지 않는다', async () => {
    const { user, socket } = renderEntered()
    const before = log().querySelectorAll('li').length

    emit(socket, COMPOSING)
    await user.type(title(), '공지{Enter}')

    expect(log().querySelectorAll('li')).toHaveLength(before)
    expect(log()).not.toHaveTextContent('제목:')
    expect(noticeTexts()).toEqual([])
    expect(screen.queryByText(/끝내시려면 행의 처음에/)).not.toBeInTheDocument()
  })
})
