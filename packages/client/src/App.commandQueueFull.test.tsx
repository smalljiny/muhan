import { act, configure, getConfig, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { App } from './App'
import { driveToEntered, emit, makeFakeSocket, sentFramesOfType } from './test/appHarness.testutil'
import { makeRoom, roomEvent } from './test/roomFixtures.testutil'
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

const advance = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms)
  })

// 조각 둘짜리 줄임말을 가진 캐릭터로 들어간다.
function enterWithAlias() {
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
  return { user, send, socket }
}

// 조각 둘짜리 줄임말이 도는 동안 스무 줄을 기다리게 하고 한 줄을 더 쳐 배너를 띄운다.
// 첫 조각(사과)만 나갔고, 100ms마다 둘째 조각(배), 짐1, 짐2… 순서로 나간다.
async function overflow() {
  const { user, send, socket } = enterWithAlias()
  await user.type(input(), '사과 배 ㅂ{Enter}')
  for (let index = 1; index <= 20; index += 1) {
    await user.type(input(), `짐${index} 버려{Enter}`)
  }
  await user.type(input(), '넘침 버려{Enter}')
  expect(screen.getByRole('alert')).toHaveTextContent(FULL_TEXT)
  const dropped = () =>
    sentFramesOfType(send, 'item:drop').map((frame) => (frame as { target?: unknown }).target)
  expect(dropped()).toEqual(['사과'])
  return { user, socket, dropped }
}

describe('App 명령 대기열 상한', () => {
  it('스무 줄까지는 받아 남기고, 넘친 줄은 배너로 알리며 어디에도 남기지 않는다', async () => {
    const { user, send } = enterWithAlias()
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

    advance(100 * 30)
    const targets = ['사과', '배', ...waiting.map((line) => line.replace(' 버려', ''))]
    expect(sentFramesOfType(send, 'item:drop')).toEqual(
      targets.map((target) => ({ type: 'item:drop', target })),
    )
  })
})

describe('App 명령 대기열 배너의 수명', () => {
  it('기다리던 명령이 성공해도 남는다', async () => {
    const { socket, dropped } = await overflow()

    advance(200)
    expect(dropped()).toEqual(['사과', '배', '짐1'])
    emit(socket, { type: 'item:dropped', items: ['짐1'], sacrificed: false, all: false })
    emit(socket, roomEvent(makeRoom()))

    expect(screen.getByRole('alert')).toHaveTextContent(FULL_TEXT)
  })

  it('자리가 난 뒤 친 줄을 받으면 그 줄이 차례를 기다리는 동안에도 사라진다', async () => {
    const { user, dropped } = await overflow()
    advance(200)
    expect(screen.getByRole('alert')).toHaveTextContent(FULL_TEXT)

    await user.type(input(), '새짐 버려{Enter}')

    expect(commandTexts()).toContain('새짐 버려')
    expect(dropped()).not.toContain('새짐')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('대기열이 다 빈 뒤 친 줄은 바로 나가면서 배너를 지운다', async () => {
    const { user, dropped } = await overflow()
    advance(100 * 30)
    expect(dropped()).toHaveLength(22)
    expect(screen.getByRole('alert')).toHaveTextContent(FULL_TEXT)

    await user.type(input(), '새짐 버려{Enter}')

    expect(dropped()).toHaveLength(23)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('줄임말 조각이 나가는 것으로는 사라지지 않는다', async () => {
    const { dropped } = await overflow()

    advance(100)

    expect(dropped()).toEqual(['사과', '배'])
    expect(screen.getByRole('alert')).toHaveTextContent(FULL_TEXT)
  })

  it('자리가 난 뒤 빈 줄을 넣어도 사라지지 않는다', async () => {
    const { user } = await overflow()
    advance(200)

    await user.type(input(), '{Enter}')
    await user.type(input(), '   {Enter}')

    expect(input()).toHaveValue('')
    expect(screen.getByRole('alert')).toHaveTextContent(FULL_TEXT)
  })

  it('또 넘치면 같은 배너가 남는다', async () => {
    const { user } = await overflow()

    await user.type(input(), '또넘침 버려{Enter}')

    expect(screen.getAllByRole('alert')).toHaveLength(1)
    expect(screen.getByRole('alert')).toHaveTextContent(FULL_TEXT)
  })

  it('닫기로 사라진다', async () => {
    const { user } = await overflow()

    await user.click(screen.getByRole('button', { name: '닫기' }))

    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('받은 줄은 보통의 거부 배너를 지우지 않는다', async () => {
    const { user, socket } = await overflow()
    emit(socket, { type: 'error', code: 'rule_rejected', message: '그런 물건이 없습니다.' })
    expect(screen.getByRole('alert')).not.toHaveTextContent(FULL_TEXT)
    advance(200)

    await user.type(input(), '새짐 버려{Enter}')

    expect(commandTexts()).toContain('새짐 버려')
    expect(screen.getByRole('alert')).toHaveTextContent('그런 물건이 없습니다.')
  })
})
