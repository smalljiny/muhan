import { act, configure, getConfig, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AliasEntry } from 'shared/protocol'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Mock } from 'vitest'

import { App } from './App'
import { interpretCommandLine } from './commandLine/interpretCommandLine'
import { driveToEntered, emit, makeFakeSocket } from './test/appHarness.testutil'
import { openExtraInputs } from './test/extraInputs.testutil'
import type { SocketLike } from './transport/wsClient'

// App 명령 입력란의 줄임말 펼침 배선(command-aliases Story 8, D12·D13) — 입력란 줄이 명령 대기열을 거쳐
// 첫 조각은 즉시, 다음 조각은 100ms 뒤에 기존 해석으로 송신되는지 본다. 말 입력란은 대기열을 거치지 않는다.

function renderWithAliases(entries: AliasEntry[]) {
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

const advance = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms)
  })

// RTL 기본 asyncWrapper는 끝에 실제 setTimeout(0)을 기다리는데, 가짜 시계에서는 그 타이머가 돌지 않아
// user-event 대기가 멈춘다. 이 파일 동안만 그 대기를 빼고(act 감싸기는 그대로) 끝나면 되돌린다.
const defaultAsyncWrapper = getConfig().asyncWrapper

beforeEach(() => {
  vi.useFakeTimers()
  configure({ asyncWrapper: async (cb: () => Promise<unknown>) => cb() })
})

afterEach(() => {
  configure({ asyncWrapper: defaultAsyncWrapper })
  vi.useRealTimers()
})

describe('App 명령 입력란 줄임말', () => {
  it('`사과 배 ㅂ`은 즉시 사과 item:drop, 100ms 뒤 배 item:drop을 보낸다', async () => {
    const { user, send } = renderWithAliases([{ name: 'ㅂ', body: '$1 버려;$2 버려' }])

    await user.type(screen.getByLabelText('명령'), '사과 배 ㅂ{Enter}')
    expect(sentFrames(send)).toEqual([{ type: 'item:drop', target: '사과' }])

    advance(100)
    expect(sentFrames(send)).toEqual([
      { type: 'item:drop', target: '사과' },
      { type: 'item:drop', target: '배' },
    ])
  })

  it('`$* 잡담` 줄임말은 펼친 원문 줄을 해석한 채팅 프레임 하나를 보낸다(D20)', async () => {
    const { user, send } = renderWithAliases([{ name: 'ㅈ', body: '$* 잡담' }])
    const expected = interpretCommandLine('Hello World 잡담')
    if (expected.kind !== 'command') throw new Error('잡담 줄이 명령으로 해석되지 않았다')

    await user.type(screen.getByLabelText('명령'), 'Hello World ㅈ{Enter}')
    advance(1000)

    expect(sentFrames(send)).toEqual([expected.command])
  })

  it('줄임말이 아닌 `사과 버려`는 지금과 같은 프레임 하나를 즉시 보낸다', async () => {
    const { user, send } = renderWithAliases([{ name: 'ㅂ', body: '$1 버려;$2 버려' }])

    await user.type(screen.getByLabelText('명령'), '사과 버려{Enter}')
    expect(sentFrames(send)).toEqual([{ type: 'item:drop', target: '사과' }])

    advance(1000)
    expect(sentFrames(send)).toEqual([{ type: 'item:drop', target: '사과' }])
  })

  it('펼치는 중 소켓이 닫히면 남은 조각을 보내지 않는다', async () => {
    const { user, send, socket } = renderWithAliases([
      { name: 'ㅂ', body: '$1 버려;$2 버려;$3 버려' },
    ])

    await user.type(screen.getByLabelText('명령'), '사과 배 감 ㅂ{Enter}')
    expect(sentFrames(send)).toEqual([{ type: 'item:drop', target: '사과' }])
    act(() => socket.onclose?.(new CloseEvent('close')))
    send.mockClear()

    advance(1000)
    expect(send).not.toHaveBeenCalled()
  })

  it('말 입력란 송신은 조각 대기 중에도 대기열을 거치지 않고 즉시 보낸다', async () => {
    const { user, send } = renderWithAliases([{ name: 'ㅂ', body: '$1 버려;$2 버려' }])

    await user.type(screen.getByLabelText('명령'), '사과 배 ㅂ{Enter}')
    openExtraInputs()
    await user.type(screen.getByLabelText('말 입력'), '안녕{Enter}')

    expect(sentFrames(send)).toEqual([
      { type: 'item:drop', target: '사과' },
      { type: 'chat:message', channel: 'say', text: '안녕' },
    ])
    advance(100)
    expect(sentFrames(send)).toEqual([
      { type: 'item:drop', target: '사과' },
      { type: 'chat:message', channel: 'say', text: '안녕' },
      { type: 'item:drop', target: '배' },
    ])
  })
})
