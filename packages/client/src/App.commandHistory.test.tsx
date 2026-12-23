import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AliasEntry } from 'shared/protocol'
import { describe, expect, it, vi } from 'vitest'

import { App } from './App'
import {
  driveToEntered,
  driveToResumed,
  emit,
  makeFakeSocket,
  sentFramesOfType,
} from './test/appHarness.testutil'
import type { SocketLike } from './transport/wsClient'

// 입력줄에서 부르는 이전 명령(web-client-command-log 스펙 §3.4) — 무엇을 언제 기억하고 어디까지 남는지 본다.
// 키마다의 동작은 CommandInput.history.test.tsx가 본다.

function renderEntered(entries: AliasEntry[] = []) {
  const user = userEvent.setup()
  const send = vi.fn<(data: string) => void>()
  const sockets: SocketLike[] = []
  render(
    <App
      socketFactory={() => {
        const socket = { ...makeFakeSocket(), send }
        sockets.push(socket)
        return socket
      }}
    />,
  )
  const latest = () => sockets[sockets.length - 1]!
  driveToEntered(latest())
  emit(latest(), { type: 'alias:table', reason: 'sync', entries })
  return { user, send, latest }
}

const input = () => screen.getByLabelText('명령')

describe('App 이전 명령', () => {
  it('친 그대로 돌아오고, 거부한 명령도 부를 수 있다', async () => {
    const { user } = renderEntered()
    await user.type(input(), '  사과   버려{Enter}')
    await user.type(input(), '말{Enter}')

    await user.keyboard('{ArrowUp}')
    expect(input()).toHaveValue('말')
    await user.keyboard('{ArrowUp}')
    expect(input()).toHaveValue('  사과   버려')
  })

  it('줄임말은 친 글만 기억한다', async () => {
    const { user, send } = renderEntered([{ name: 'ㅂ', body: '$1 버려;$2 버려' }])
    await user.type(input(), '사과 배 ㅂ{Enter}')
    await waitFor(() => expect(sentFramesOfType(send, 'item:drop')).toHaveLength(2))

    await user.keyboard('{ArrowUp}{ArrowUp}')

    expect(input()).toHaveValue('사과 배 ㅂ')
  })

  it('바로 보내는 버튼으로 한 일과 공백뿐인 줄은 기억하지 않는다', async () => {
    const { user, send } = renderEntered()
    await user.type(input(), '북{Enter}')
    await user.click(screen.getByRole('button', { name: '숨어' }))
    expect(sentFramesOfType(send, 'world:hide')).toHaveLength(1)
    await user.type(input(), '   {Enter}')

    await user.keyboard('{ArrowUp}')

    expect(input()).toHaveValue('북')
  })

  it('글쓰기 중에는 부르지 않고 Esc는 지금 줄만 비우며, 쓴 줄은 기억하지 않는다', async () => {
    const { user, send, latest } = renderEntered()
    await user.type(input(), '북{Enter}')
    emit(latest(), { type: 'mail:composing', recipient: '철수' })

    await user.type(input(), '첫 줄{Enter}')
    await user.keyboard('{ArrowUp}')
    expect(input()).toHaveValue('')
    await user.type(input(), '지울 줄{ArrowUp}')
    expect(input()).toHaveValue('지울 줄')
    await user.keyboard('{Escape}')
    expect(input()).toHaveValue('')
    expect(screen.getByText(/편지를 쓰는 중/)).toBeInTheDocument()

    await user.type(input(), '.{Enter}')
    expect(sentFramesOfType(send, 'mail:send')).toEqual([
      expect.objectContaining({ lines: ['첫 줄'] }),
    ])
    await user.keyboard('{ArrowUp}')
    expect(input()).toHaveValue('북')
  })

  it('재접속해 입력줄이 다시 만들어져도 이전 명령을 부를 수 있다', async () => {
    const { user, latest } = renderEntered()
    await user.type(input(), '북{Enter}')
    const before = input()
    const closed = latest()

    act(() => closed.onclose?.(new CloseEvent('close')))
    await user.click(screen.getByRole('button', { name: '재연결' }))
    expect(latest()).not.toBe(closed)
    driveToResumed(latest())

    expect(input()).not.toBe(before)
    await user.click(input())
    await user.keyboard('{ArrowUp}')
    expect(input()).toHaveValue('북')
  })
})
