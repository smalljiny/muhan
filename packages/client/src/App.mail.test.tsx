import { act, configure, fireEvent, getConfig, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AliasEntry } from 'shared/protocol'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Mock } from 'vitest'

import { App } from './App'
import { driveToEntered, driveToResumed, emit, makeFakeSocket } from './test/appHarness.testutil'
import type { SocketLike } from './transport/wsClient'

// App 편지 쓰기 배선(post-office-mail 계획 Story 9 T9.4, OQ4·OQ6, web-client-compose-box 스펙 §3) — 쓰기 허락이 오면
// 입력줄 자리에 글쓰기 칸이 열리고, 쓴 글은 명령 해석·줄임말 펼치기·명령 대기열을 거치지 않고 mail:send 하나로 나간다.

const COMPOSING = { type: 'mail:composing', recipient: '철수' }
const CANCELLED = '편지 쓰기를 그만두었습니다.'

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
const body = () => screen.getByRole('textbox', { name: '내용' })
const closed = () => screen.queryByRole('textbox', { name: '내용' }) === null
const button = (name: string) => screen.getByRole('button', { name })
const log = () => screen.getByRole('log', { name: '기록' })
const write = (text: string) => fireEvent.change(body(), { target: { value: text } })

const advance = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms)
  })

// App.aliases.test.tsx와 같은 이유로 가짜 시계 동안 RTL asyncWrapper의 실제 setTimeout(0) 대기를 뺀다.
const defaultAsyncWrapper = getConfig().asyncWrapper

beforeEach(() => {
  vi.useFakeTimers()
  configure({ asyncWrapper: async (cb: () => Promise<unknown>) => cb() })
})

afterEach(() => {
  configure({ asyncWrapper: defaultAsyncWrapper })
  vi.useRealTimers()
})

describe('App 편지 쓰기', () => {
  it('쓰기 허락 뒤 칸에 쓴 글을 `.`에서 mail:send 하나로 보내고 명령 해석으로 돌아온다', async () => {
    const { user, send, socket } = renderEntered()

    await user.type(input(), '철수 편지보내기{Enter}')
    expect(sentFrames(send)).toEqual([{ type: 'mail:compose', recipient: '철수' }])
    send.mockClear()

    emit(socket, COMPOSING)
    expect(screen.queryByLabelText('명령')).not.toBeInTheDocument()
    expect(screen.getByText('철수에게 편지를 쓰는 중')).toBeInTheDocument()
    expect(screen.getByText('0 / 40줄')).toBeInTheDocument()

    await user.type(body(), '안녕{Enter}{Enter}사과 버려')
    expect(send).not.toHaveBeenCalled()
    expect(screen.getByText('3 / 40줄')).toBeInTheDocument()

    await user.type(body(), '{Enter}.{Enter}')
    expect(sentFrames(send)).toEqual([
      { type: 'mail:send', recipient: '철수', lines: ['안녕', '', '사과 버려'] },
    ])
    expect(closed()).toBe(true)
    send.mockClear()

    await user.type(input(), '사과 버려{Enter}')
    expect(sentFrames(send)).toEqual([{ type: 'item:drop', target: '사과' }])
  })

  it('`보내기`로 보낸 프레임은 보인 줄 수와 같고 이어서 눌러도 한 번만 간다', async () => {
    const { user, send, socket } = renderEntered()
    emit(socket, COMPOSING)
    const long = '가'.repeat(100)
    write(`${long}\n\n  끝  \n\n`)
    expect(screen.getByText('5 / 40줄')).toBeInTheDocument()

    const sendButton = button('보내기')
    await user.click(sendButton)
    fireEvent.click(sendButton)

    expect(sentFrames(send)).toEqual([
      {
        type: 'mail:send',
        recipient: '철수',
        lines: ['가'.repeat(39), '가'.repeat(39), '가'.repeat(22), '', '  끝  '],
      },
    ])
    expect(closed()).toBe(true)
    expect(log()).not.toHaveTextContent(CANCELLED)
  })

  it('쓰기 전부터 입력줄에 있던 글은 칸을 닫으면 돌아온다', async () => {
    const { user, send, socket } = renderEntered()
    await user.type(input(), '사과 버')
    emit(socket, COMPOSING)
    expect(body()).toHaveValue('')

    await user.click(button('그만두기'))

    expect(input()).toHaveValue('사과 버')
    await user.type(input(), '려{Enter}')
    expect(sentFrames(send)).toEqual([{ type: 'item:drop', target: '사과' }])
  })

  it('쓰기 허락 전에 친 줄은 명령으로 해석된다', async () => {
    const { user, send } = renderEntered()

    await user.type(input(), '철수 편지보내기{Enter}')
    await user.type(input(), '사과 버려{Enter}')

    expect(sentFrames(send)).toEqual([
      { type: 'mail:compose', recipient: '철수' },
      { type: 'item:drop', target: '사과' },
    ])
  })

  it('줄임말 펼치는 중 쓰기 허락이 오면 남은 조각을 버린다(OQ6)', async () => {
    const { user, send, socket } = renderEntered([
      { name: 'ㅁ', body: '철수 편지보내기;사과 버려' },
    ])

    await user.type(input(), 'ㅁ{Enter}')
    expect(sentFrames(send)).toEqual([{ type: 'mail:compose', recipient: '철수' }])

    emit(socket, COMPOSING)
    advance(1000)

    expect(sentFrames(send)).toEqual([{ type: 'mail:compose', recipient: '철수' }])
  })

  it('쓰는 중 줄임말 이름과 같은 줄은 펼치지 않고 본문이 된다', async () => {
    const { user, send, socket } = renderEntered([{ name: 'ㅁ', body: '사과 버려;배 버려' }])
    emit(socket, COMPOSING)

    await user.type(body(), 'ㅁ{Enter}')
    advance(1000)
    expect(send).not.toHaveBeenCalled()

    await user.type(body(), '.{Enter}')
    expect(sentFrames(send)).toEqual([{ type: 'mail:send', recipient: '철수', lines: ['ㅁ'] }])
  })

  it('쓰는 중 소켓이 닫히면 쓰던 글을 버려 재진입 뒤 `.`가 mail:send를 보내지 않는다', async () => {
    const { user, send, socket } = renderEntered()
    emit(socket, COMPOSING)
    await user.type(body(), '안녕{Enter}')

    act(() => socket.onclose?.(new CloseEvent('close')))
    await user.click(screen.getByRole('button', { name: '재연결' }))
    driveToResumed(socket)
    send.mockClear()

    expect(closed()).toBe(true)
    await user.type(input(), '.{Enter}')
    expect(
      sentFrames(send).filter((frame) => (frame as { type: string }).type === 'mail:send'),
    ).toEqual([])

    emit(socket, COMPOSING)
    expect(body()).toHaveValue('')
  })

  it('쓰는 중 새 쓰기 허락이 오면 쓰던 글을 버리고 새 칸을 연다', async () => {
    const { user, send, socket } = renderEntered()
    emit(socket, COMPOSING)
    await user.type(body(), '안녕')

    emit(socket, COMPOSING)
    expect(body()).toHaveValue('')
    expect(screen.getByText('0 / 40줄')).toBeInTheDocument()

    await user.type(body(), '다시')
    emit(socket, { type: 'mail:composing', recipient: '영희' })
    expect(body()).toHaveValue('')
    await user.type(body(), '영희야{Enter}.{Enter}')
    expect(sentFrames(send)).toEqual([{ type: 'mail:send', recipient: '영희', lines: ['영희야'] }])
  })

  it('쓰는 중 다른 이벤트가 와도 쓰던 글이 남는다', async () => {
    const { user, socket } = renderEntered()
    emit(socket, COMPOSING)
    await user.type(body(), '안녕')
    emit(socket, { type: 'mail:waiting' })
    expect(body()).toHaveValue('안녕')
  })

  it('쓰는 중 캐릭터가 바뀌면 쓰던 글을 버리고 칸을 닫는다', async () => {
    const { user, send, socket } = renderEntered()
    emit(socket, COMPOSING)
    await user.type(body(), '안녕')

    emit(socket, { type: 'session:entered', characterId: 'c2' })

    expect(closed()).toBe(true)
    expect(sentFrames(send).filter((it) => (it as { type: string }).type === 'mail:send')).toEqual(
      [],
    )
    emit(socket, COMPOSING)
    expect(body()).toHaveValue('')
  })

  it('확정 뒤 서버가 거부하면 배너만 보이고 composer는 초안 없이 쉰다(OQ4)', async () => {
    const { user, send, socket } = renderEntered()
    emit(socket, COMPOSING)
    await user.type(body(), '안녕{Enter}.{Enter}')
    send.mockClear()

    emit(socket, {
      type: 'error',
      code: 'rule_rejected',
      message: '그 사람의 우편함이 가득 찼습니다.',
    })

    expect(screen.getByRole('alert')).toHaveTextContent('그 사람의 우편함이 가득 찼습니다.')
    expect(screen.queryByText(/편지를 쓰는 중/)).not.toBeInTheDocument()
    await user.type(input(), '사과 버려{Enter}')
    expect(sentFrames(send)).toEqual([{ type: 'item:drop', target: '사과' }])
  })

  it.each([
    ['빈 글', '.', '내용을 써야 합니다.'],
    ['40줄을 넘은 글', `${'줄\n'.repeat(41)}.`, '40줄까지 쓸 수 있습니다.'],
  ])('%s은 버튼도 `.`도 보내지 않고 까닭을 보인다', async (_name, text, reason) => {
    const { user, send, socket } = renderEntered()
    emit(socket, COMPOSING)
    expect(screen.queryByText(reason)).not.toBeInTheDocument()
    expect(button('보내기')).toBeDisabled()

    write(text)
    await user.type(body(), '{Enter}')

    expect(send).not.toHaveBeenCalled()
    expect(body()).toHaveValue(text)
    expect(screen.getByText(reason)).toBeInTheDocument()

    write(text.slice(0, -1))
    fireEvent.click(button('보내기'))
    expect(send).not.toHaveBeenCalled()
    expect(screen.getByText(reason)).toBeInTheDocument()
  })

  it('`그만두기`는 보내지 않고 칸을 닫으며 전체 탭에만 알림 한 줄을 남긴다', async () => {
    const { user, send, socket } = renderEntered()
    emit(socket, COMPOSING)
    await user.type(body(), '안녕')

    const cancel = button('그만두기')
    await user.click(cancel)
    fireEvent.click(cancel)

    expect(send).not.toHaveBeenCalled()
    expect(closed()).toBe(true)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getAllByText(CANCELLED)).toHaveLength(1)
    const row = screen.getByText(CANCELLED).closest('li')
    expect(row).toHaveTextContent(`알림 ${CANCELLED}`)
    expect(row).not.toHaveAttribute('data-command')
    expect(log().querySelector('li:last-child')).toBe(row)

    for (const tab of ['전투', '대화']) {
      await user.click(button(tab))
      expect(screen.queryByText(CANCELLED)).not.toBeInTheDocument()
    }

    // 이전 명령에도 들지 않는다.
    await user.click(input())
    await user.keyboard('{ArrowUp}')
    expect(input()).toHaveValue('')
  })

  it('쓰기 허락은 로그에 줄을 남기지 않고 배너도 띄우지 않는다', () => {
    const { socket } = renderEntered()
    const before = log().querySelectorAll('li').length

    emit(socket, COMPOSING)

    expect(log().querySelectorAll('li')).toHaveLength(before)
    expect(log()).not.toHaveTextContent('문장처음에')
    expect(log()).not.toHaveTextContent('각 행은 80자')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
