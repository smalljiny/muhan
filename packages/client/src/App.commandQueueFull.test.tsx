import { act, configure, getConfig, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { App } from './App'
import { driveToEntered, emit, makeFakeSocket, sentFramesOfType } from './test/appHarness.testutil'
import { mapEvent } from './test/mapFixtures.testutil'
import { noticeTexts } from './test/noticeRows.testutil'
import { commandTexts } from './test/optionsTable.testutil'
import { mapButton, mapOverlays } from './test/regionMapApp.testutil'
import { makeRoom, roomEvent } from './test/roomFixtures.testutil'
import { stubViewport } from './test/viewport.testutil'
import type { SocketLike } from './transport/wsClient'

// 명령 대기열이 가득 찼을 때의 화면(alias-followups 스펙 §3.1) — 까닭은 로그의 `알림` 줄로 남고, 넘친 줄은
// 보내지도 명령 줄과 이전 명령에 남기지도 않는다.

const FULL_TEXT = '기다리는 명령이 너무 많습니다. 잠시 후 다시 하세요.'

const input = () => screen.getByLabelText('명령')
// 대기열이 찼다고 알리는 `알림` 줄.
const fullNotices = () => noticeTexts().filter((text) => text === FULL_TEXT)

// 가짜 시계에서 user-event 대기가 멈추지 않게 하는 설정이다. 까닭은 App.aliases.test.tsx에 있다.
const defaultAsyncWrapper = getConfig().asyncWrapper

beforeEach(() => {
  stubViewport(1440)
  vi.useFakeTimers()
  configure({ asyncWrapper: async (cb: () => Promise<unknown>) => cb() })
})

afterEach(() => {
  configure({ asyncWrapper: defaultAsyncWrapper })
  vi.useRealTimers()
  vi.unstubAllGlobals()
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

// 조각 둘짜리 줄임말이 도는 동안 스무 줄을 기다리게 하고 한 줄을 더 쳐 넘치게 한다.
// 첫 조각(사과)만 나갔고, 100ms마다 둘째 조각(배), 짐1, 짐2… 순서로 나간다.
async function overflow(prepare?: (world: ReturnType<typeof enterWithAlias>) => Promise<void>) {
  const world = enterWithAlias()
  await prepare?.(world)
  const { user, send, socket } = world
  await user.type(input(), '사과 배 ㅂ{Enter}')
  for (let index = 1; index <= 20; index += 1) {
    await user.type(input(), `짐${index} 버려{Enter}`)
  }
  await user.type(input(), '넘침 버려{Enter}')
  expect(fullNotices()).toHaveLength(1)
  const dropped = () =>
    sentFramesOfType(send, 'item:drop').map((frame) => (frame as { target?: unknown }).target)
  expect(dropped()).toEqual(['사과'])
  return { user, socket, dropped }
}

describe('App 명령 대기열 상한', () => {
  it('스무 줄까지는 받아 남기고, 넘친 줄은 `알림` 한 줄로 알리며 어디에도 남기지 않는다', async () => {
    const { user, send } = enterWithAlias()
    const waiting = Array.from({ length: 20 }, (_, index) => `짐${index + 1} 버려`)

    await user.type(input(), '사과 배 ㅂ{Enter}')
    for (const line of waiting) await user.type(input(), `${line}{Enter}`)
    expect(commandTexts()).toEqual(['사과 배 ㅂ', ...waiting])
    expect(fullNotices()).toHaveLength(0)

    await user.type(input(), '넘침 버려{Enter}')

    expect(fullNotices()).toHaveLength(1)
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

describe('App 명령 대기열의 알림 줄', () => {
  it('앞선 명령이 성공해 오류 상태가 지워지고 새 줄을 받은 뒤에도 남는다', async () => {
    const { user, socket, dropped } = await overflow(async (it) => {
      emit(it.socket, roomEvent(makeRoom()))
      await it.user.click(mapButton())
      emit(it.socket, mapEvent())
    })
    // 오류 상태는 연 지도 위의 안내로 드러난다.
    expect(mapOverlays()).toEqual([{ role: null, text: FULL_TEXT }])

    advance(200)
    expect(dropped()).toEqual(['사과', '배', '짐1'])
    emit(socket, { type: 'item:dropped', items: ['짐1'], sacrificed: false, all: false })
    expect(mapOverlays()).toEqual([])
    expect(fullNotices()).toHaveLength(1)

    await user.type(input(), '새짐 버려{Enter}')

    expect(commandTexts()).toContain('새짐 버려')
    expect(fullNotices()).toHaveLength(1)
  })

  it('넘칠 때마다 한 줄씩 는다', async () => {
    const { user } = await overflow()

    await user.type(input(), '또넘침 버려{Enter}')

    expect(fullNotices()).toHaveLength(2)
  })

  it('새 줄을 받는 것만으로는 걸려 있는 오류 배너를 지우지 않는다', async () => {
    const { user, socket } = enterWithAlias()
    emit(socket, { type: 'error', code: 'internal', message: '서버 오류' })

    await user.type(input(), '새짐 버려{Enter}')

    expect(commandTexts()).toContain('새짐 버려')
    expect(screen.getByRole('alert')).toHaveTextContent('서버 오류')
  })
})
