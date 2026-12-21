import { act, configure, getConfig, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AliasEntry } from 'shared/protocol'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Mock } from 'vitest'

import { App } from './App'
import { driveToEntered, driveToResumed, emit, makeFakeSocket } from './test/appHarness.testutil'
import type { SocketLike } from './transport/wsClient'

// App 편지 쓰기 배선(post-office-mail 계획 Story 9 T9.4, OQ4·OQ6) — 쓰기 허락 뒤 입력란 줄은 명령 해석·줄임말
// 펼치기·명령 대기열을 거치지 않고 composer로 모이며, `.`에서 mail:send 하나로 나간다.

const COMPOSING = { type: 'mail:composing', recipient: '철수' }
const TOO_LONG = '편지가 너무 깁니다. 줄 처음에 [.]을 치면 보냅니다.'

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
  it('쓰기 허락 뒤 줄을 모아 `.`에서 mail:send 하나로 보내고 명령 해석으로 돌아온다', async () => {
    const { user, send, socket } = renderEntered()

    await user.type(input(), '철수 편지보내기{Enter}')
    expect(sentFrames(send)).toEqual([{ type: 'mail:compose', recipient: '철수' }])
    send.mockClear()

    emit(socket, COMPOSING)
    expect(input()).toHaveAttribute('placeholder', '-: ')
    expect(
      screen.getByText(
        /편지 내용을 입력하십시요\. 문장처음에 \[\.\]을 치시면 편지쓰기를 종료합니다\./,
      ),
    ).toBeInTheDocument()
    expect(screen.getByText(/각 행은 80자를 넘길 수 없습니다\./)).toBeInTheDocument()
    expect(screen.getByText('철수에게 편지를 쓰는 중 (0/40줄)')).toBeInTheDocument()

    await user.type(input(), '안녕{Enter}')
    expect(input()).toHaveAttribute('placeholder', ': ')
    await user.type(input(), '{Enter}')
    await user.type(input(), '사과 버려{Enter}')
    expect(send).not.toHaveBeenCalled()
    expect(screen.getByText('철수에게 편지를 쓰는 중 (3/40줄)')).toBeInTheDocument()

    await user.type(input(), '.{Enter}')
    expect(sentFrames(send)).toEqual([
      { type: 'mail:send', recipient: '철수', lines: ['안녕', '', '사과 버려'] },
    ])
    expect(input()).not.toHaveAttribute('placeholder', ': ')
    send.mockClear()

    await user.type(input(), '사과 버려{Enter}')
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

  it('쓰는 중 줄임말 이름과 같은 줄은 펼치지 않고 한 줄로 모은다', async () => {
    const { user, send, socket } = renderEntered([{ name: 'ㅁ', body: '사과 버려;배 버려' }])
    emit(socket, COMPOSING)

    await user.type(input(), 'ㅁ{Enter}')
    advance(1000)
    expect(send).not.toHaveBeenCalled()

    await user.type(input(), '.{Enter}')
    expect(sentFrames(send)).toEqual([{ type: 'mail:send', recipient: '철수', lines: ['ㅁ'] }])
  })

  it('쓰는 중 소켓이 닫히면 모은 줄을 버려 재진입 뒤 `.`가 mail:send를 보내지 않는다', async () => {
    const { user, send, socket } = renderEntered()
    emit(socket, COMPOSING)
    await user.type(input(), '안녕{Enter}')

    act(() => socket.onclose?.(new CloseEvent('close')))
    await user.click(screen.getByRole('button', { name: '재연결' }))
    driveToResumed(socket)
    send.mockClear()

    expect(input()).not.toHaveAttribute('placeholder', ': ')
    await user.type(input(), '.{Enter}')
    expect(
      sentFrames(send).filter((frame) => (frame as { type: string }).type === 'mail:send'),
    ).toEqual([])
  })

  it('확정 뒤 서버가 거부하면 배너만 보이고 composer는 초안 없이 쉰다(OQ4)', async () => {
    const { user, send, socket } = renderEntered()
    emit(socket, COMPOSING)
    await user.type(input(), '안녕{Enter}')
    await user.type(input(), '.{Enter}')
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

  it('40줄을 모은 뒤의 줄은 배너로 알리고 보내지 않는다', async () => {
    const { user, send, socket } = renderEntered()
    emit(socket, COMPOSING)

    for (let i = 0; i < 40; i++) await user.type(input(), `줄${i}{Enter}`)
    await user.type(input(), '넘침{Enter}')

    expect(screen.getByRole('alert')).toHaveTextContent(TOO_LONG)
    expect(send).not.toHaveBeenCalled()
    expect(screen.getByText('철수에게 편지를 쓰는 중 (40/40줄)')).toBeInTheDocument()
  })
})
