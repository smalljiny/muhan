import { configure, getConfig, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Mock } from 'vitest'

import { App } from './App'
import { driveToEntered, emit, makeFakeSocket } from './test/appHarness.testutil'
import type { SocketLike } from './transport/wsClient'

// App 투표 대화 배선(vote-booth-ballot 스펙 §3.7) — 입력란 `투표`가 vote:open을 보내고, vote:composing 뒤 입력란 줄은
// 명령 해석을 거치지 않고 composer 투표 갈래로 가며, 마지막 문항에서 vote:cast 하나로 나간다.

// command11.c:281·313·360, 입력란 placeholder는 앞뒤 공백까지 원문이다.
const CHOICE_PROMPT = '당신의 선택은? : '
// command11.c:291
const CHANGE_PROMPT = '당신의 선택을 바꾸시겠습니까? (y/n): '

function renderEntered() {
  const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) })
  const send = vi.fn<(data: string) => void>()
  const socket: SocketLike = { ...makeFakeSocket(), send }
  render(<App socketFactory={() => socket} />)
  driveToEntered(socket)
  emit(socket, { type: 'alias:table', reason: 'sync', entries: [] })
  send.mockClear()
  return { user, send, socket }
}

function sentFrames(send: Mock<(data: string) => void>): unknown[] {
  return send.mock.calls.map((call) => JSON.parse(call[0]) as unknown)
}

const input = () => screen.getByLabelText('명령')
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

describe('App 투표 대화', () => {
  it('투표 → 문항마다 첫 글자를 모아 마지막 문항에서 vote:cast 하나를 보낸다', async () => {
    const { user, send, socket } = renderEntered()

    await user.type(input(), '아무거나 투표{Enter}')
    expect(sentFrames(send)).toEqual([{ type: 'vote:open' }])
    send.mockClear()

    const questions = ['첫째 문항', '둘째 문항']
    emit(socket, { type: 'vote:composing', revision: 3, questions, alreadyVoted: false })
    expect(input()).toHaveAttribute('placeholder', CHOICE_PROMPT)

    await user.type(input(), 'a{Enter}')
    expect(screen.getByText('둘째 문항')).toBeInTheDocument()
    expect(send).not.toHaveBeenCalled()
    await user.type(input(), 'B{Enter}')
    expect(sentFrames(send)).toEqual([{ type: 'vote:cast', revision: 3, choices: 'AB' }])

    emit(socket, { type: 'vote:recorded' })
    expect(screen.getByText('투표를 하였습니다.')).toBeInTheDocument()
    expect(input()).not.toHaveAttribute('placeholder', CHOICE_PROMPT)
  })

  it('이미 투표했으면 y/n을 묻고, 빈 줄 선택은 보내지 않고 배너와 로그에 남기며 중단한다', async () => {
    const { user, send, socket } = renderEntered()
    emit(socket, { type: 'vote:composing', revision: 3, questions: ['첫째'], alreadyVoted: true })
    expect(screen.getByText('당신은 이미 투표를 했습니다.')).toBeInTheDocument()
    expect(input()).toHaveAttribute('placeholder', CHANGE_PROMPT)

    await user.type(input(), 'y{Enter}')
    expect(input()).toHaveAttribute('placeholder', CHOICE_PROMPT)
    await user.type(input(), '{Enter}')
    expect(screen.getByRole('alert')).toHaveTextContent('잘못된 선택입니다. 중단합니다.')
    const logged = within(screen.getByRole('log')).getByText('잘못된 선택입니다. 중단합니다.')
    expect(logged.closest('li')).toHaveTextContent('알림 잘못된 선택입니다. 중단합니다.')
    expect(send).not.toHaveBeenCalled()

    await user.type(input(), '사과 버려{Enter}')
    expect(sentFrames(send)).toEqual([{ type: 'item:drop', target: '사과' }])
  })
})
