import { act, configure, getConfig, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { App } from './App'
import { driveToEntered, emit, makeFakeSocket, sentFramesOfType } from './test/appHarness.testutil'
import type { SocketLike } from './transport/wsClient'

// 명령 대기열이 가득 찼을 때의 화면(alias-followups 스펙 §3.1) — 넘친 줄은 배너로 까닭을 알리고, 보내지도
// 로그와 이전 명령에 남기지도 않는다.

const FULL_TEXT = '기다리는 명령이 너무 많습니다. 잠시 후 다시 하세요.'

const input = () => screen.getByLabelText('명령')
const commandTexts = () =>
  [...screen.getByRole('log', { name: '기록' }).querySelectorAll('[data-command] code')].map(
    (code) => code.textContent,
  )

// 가짜 시계에서 user-event 대기가 멈추지 않게 하는 설정이다. 까닭은 App.aliases.test.tsx에 있다.
const defaultAsyncWrapper = getConfig().asyncWrapper

beforeEach(() => {
  vi.useFakeTimers()
  configure({ asyncWrapper: async (cb: () => Promise<unknown>) => cb() })
})

afterEach(() => {
  configure({ asyncWrapper: defaultAsyncWrapper })
  vi.useRealTimers()
})

describe('App 명령 대기열 상한', () => {
  it('스무 줄까지는 받아 남기고, 넘친 줄은 배너로 알리며 어디에도 남기지 않는다', async () => {
    const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) })
    const send = vi.fn<(data: string) => void>()
    const socket: SocketLike = { ...makeFakeSocket(), send }
    render(<App socketFactory={() => socket} />)
    driveToEntered(socket)
    emit(socket, {
      type: 'alias:table',
      reason: 'sync',
      entries: [{ name: 'ㅂ', body: '$1 버려;$2 버려' }],
    })
    const waiting = Array.from({ length: 20 }, (_, index) => `짐${index + 1} 버려`)

    await user.type(input(), '사과 배 ㅂ{Enter}')
    for (const line of waiting) await user.type(input(), `${line}{Enter}`)
    expect(commandTexts()).toEqual(['사과 배 ㅂ', ...waiting])
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    await user.type(input(), '넘침 버려{Enter}')

    expect(screen.getByRole('alert')).toHaveTextContent(FULL_TEXT)
    expect(commandTexts()).toEqual(['사과 배 ㅂ', ...waiting])
    await user.keyboard('{ArrowUp}')
    expect(input()).toHaveValue('짐20 버려')

    act(() => {
      vi.advanceTimersByTime(100 * 30)
    })
    const targets = ['사과', '배', ...waiting.map((line) => line.replace(' 버려', ''))]
    expect(sentFramesOfType(send, 'item:drop')).toEqual(
      targets.map((target) => ({ type: 'item:drop', target })),
    )
  })
})
