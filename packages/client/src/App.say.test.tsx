import { act, cleanup, configure, getConfig, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AliasEntry } from 'shared/protocol'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Mock } from 'vitest'

import { App } from './App'
import { driveToEntered, emit, makeFakeSocket } from './test/appHarness.testutil'
import { openExtraInputs } from './test/extraInputs.testutil'
import type { SocketLike } from './transport/wsClient'

// App 명령 입력란 말하기 배선(command-line-say Story 3, 스펙 §3.4·D6·D7·D9) — 입력란 말하기 줄이 말 입력란과
// 같은 chat:message 프레임을 보내고, 줄임말 가로채기·조각 간격·편지 작성 우선·사용자 줄 `;` 미분할이
// 원본 순서(alias.c:107·112-123)대로인지 본다.

const SAY_HELLO = { type: 'chat:message', channel: 'say', text: '안녕하세요.' }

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

describe('App 명령 입력란 말하기', () => {
  it('입력란 `안녕하세요.`는 말 입력란의 같은 초안과 같은 프레임을 보낸다(D9)', async () => {
    const first = renderEntered()
    await first.user.type(input(), '안녕하세요.{Enter}')
    const fromCommandLine = sentFrames(first.send)
    cleanup()

    const second = renderEntered()
    openExtraInputs()
    await second.user.type(screen.getByLabelText('말 입력'), '안녕하세요.{Enter}')
    const fromSayInput = sentFrames(second.send)

    expect(fromCommandLine).toEqual([SAY_HELLO])
    expect(fromSayInput).toEqual([SAY_HELLO])
  })

  it('`안녕 말`은 동사 앞 원문을 말하고, 본문 없는 `말`은 프레임 없이 원본 문구를 보인다', async () => {
    const { user, send } = renderEntered()

    await user.type(input(), '안녕 말{Enter}')
    expect(sentFrames(send)).toEqual([{ type: 'chat:message', channel: 'say', text: '안녕' }])
    send.mockClear()

    await user.type(input(), '말{Enter}')
    expect(send).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('뭘 말하고 싶으세요?')
  })

  it('줄임말 조각의 말하기 줄은 즉시 말하고, 다음 조각은 100ms 뒤에 보낸다(D6)', async () => {
    const { user, send } = renderEntered([{ name: '인사', body: '안녕하세요.;북' }])

    await user.type(input(), '인사{Enter}')
    expect(sentFrames(send)).toEqual([SAY_HELLO])

    advance(100)
    expect(sentFrames(send)).toEqual([SAY_HELLO, { type: 'world:move', direction: '북' }])
  })

  it('이름이 `말`인 줄임말은 말하기 줄을 가로챈다(alias.c:107)', async () => {
    const { user, send } = renderEntered([{ name: '말', body: '북' }])

    await user.type(input(), '안녕.{Enter}')
    advance(1000)

    expect(sentFrames(send)).toEqual([{ type: 'world:move', direction: '북' }])
  })

  it('편지 작성 중에는 말하기 줄도 편지 줄이 된다(D7)', async () => {
    const { user, send, socket } = renderEntered()

    await user.type(input(), '철수 편지보내기{Enter}')
    expect(sentFrames(send)).toEqual([{ type: 'mail:compose', recipient: '철수' }])
    send.mockClear()
    emit(socket, { type: 'mail:composing', recipient: '철수' })

    await user.type(input(), '안녕.{Enter}')
    expect(send).not.toHaveBeenCalled()
    expect(screen.getByText('철수에게 편지를 쓰는 중 (1/40줄)')).toBeInTheDocument()

    await user.type(input(), '.{Enter}')
    expect(sentFrames(send)).toEqual([{ type: 'mail:send', recipient: '철수', lines: ['안녕.'] }])
  })

  it('사용자 줄 `안녕;북.`은 `;`로 나누지 않고 말하기 하나로 보낸다(alias.c:112-123)', async () => {
    const { user, send } = renderEntered()

    await user.type(input(), '안녕;북.{Enter}')
    expect(sentFrames(send)).toEqual([{ type: 'chat:message', channel: 'say', text: '안녕;북.' }])

    advance(1000)
    expect(sentFrames(send)).toEqual([{ type: 'chat:message', channel: 'say', text: '안녕;북.' }])
  })
})
