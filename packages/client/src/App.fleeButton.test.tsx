import { act, fireEvent } from '@testing-library/react'
import type { ServerEvent } from 'shared/protocol'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { RAPID_PRESS_MS } from './components/pressOnce'
import { alignClocks } from './test/alignedClock.testutil'
import { emit } from './test/appHarness.testutil'
import { disconnect, input, suggestionLabels } from './test/optionsTable.testutil'
import { button, openAndWrite, PHONE, renderRoom, tap, write } from './test/phoneKeyboard.testutil'
import { SERVER_EVENT_SAMPLES as S } from './test/serverEventSamples.testutil'
import { stubViewport, type FakeViewport } from './test/viewport.testutil'

// 추천 줄의 `도망`(fight-buttons 스펙 §3.3) — 터치 화면에서 싸우지 않는 것이 확실할 때만 흐리고 누름을 버리는지 본다.

const FIGHT: ServerEvent = { type: 'combat:state', fighting: true, opponentIds: ['m1'] }
const PEACE: ServerEvent = { type: 'combat:state', fighting: false, opponentIds: [] }
const DIALOG = S['family:composing']
const MAIL = { type: 'mail:composing', recipient: '나래' }

const FLEE_FRAME = { type: 'combat:flee' }
const ATTACK = '들쥐 공격'

const flee = () => button('도망')
/** 흐리지만 초점을 받을 수 있다. */
const expectOff = () => {
  expect(flee()).toHaveAttribute('aria-disabled', 'true')
  expect(flee()).not.toHaveAttribute('disabled')
}
const expectOn = () => {
  expect(flee()).not.toHaveAttribute('aria-disabled')
  expect(flee()).toBeEnabled()
}

let viewport: FakeViewport

beforeEach(() => {
  viewport = stubViewport(PHONE, { coarse: true })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

alignClocks(1_000_000)

const wait = (ms: number) => vi.setSystemTime(Date.now() + ms)

describe('App 터치 화면에서 싸우지 않을 때의 도망', () => {
  it('흐리고, 손가락, 마우스, Enter로 눌러도 나가지 않는다', async () => {
    const { user, frames } = renderRoom(PEACE)
    expectOff()

    tap('도망')
    await user.click(flee())
    act(() => flee().focus())
    await user.keyboard('{Enter}')

    expect(flee()).toHaveFocus()
    expect(frames()).toEqual([])
  })

  it('눌러도 모르는 명령의 추천이 물러나지 않는다', () => {
    renderRoom(PEACE)
    openAndWrite('공격 들쥐')
    tap('보내기')
    tap('닫기')
    const labels = suggestionLabels()
    expect(labels.slice(0, 3)).toEqual(['도망', `${ATTACK}›`, '도움말'])

    tap('도망')

    expect(suggestionLabels()).toEqual(labels)
  })

  it('싸움이 끝나도 초점이 남고, 다시 싸우면 바로 눌린다', () => {
    const { socket, frames } = renderRoom(FIGHT)
    act(() => flee().focus())

    emit(socket, PEACE)
    expectOff()
    expect(flee()).toHaveFocus()

    emit(socket, FIGHT)
    expectOn()
    expect(flee()).toHaveFocus()
    tap('도망')
    expect(frames()).toEqual([FLEE_FRAME])
  })

  it.each<[string, readonly unknown[], () => void]>([
    ['이름을 고른 때', [], () => tap('들쥐')],
    [
      '글을 쓰고 닫은 때',
      [],
      () => {
        openAndWrite('들쥐 ')
        tap('닫기')
      },
    ],
    ['한 줄 대화 중', [DIALOG], () => undefined],
    ['글쓰기 중', [MAIL], () => undefined],
  ])('%s에도 흐리고 나가지 않는다', (_name, events, prepare) => {
    const { frames } = renderRoom(PEACE, ...events)
    prepare()
    expectOff()

    tap('도망')

    expect(frames()).toEqual([])
  })

  it('도망친 뒤에 이어 두드린 것은 나가지 않는다', () => {
    const { socket, frames } = renderRoom(FIGHT)
    tap('도망')
    emit(socket, PEACE)

    wait(100)
    tap('도망')

    expect(frames()).toEqual([FLEE_FRAME])
  })

  it('버린 누름이 싸움 버튼을 두드리던 자리의 막음을 풀지 않는다', () => {
    const { socket, frames } = renderRoom(FIGHT)
    wait(1000)
    tap(ATTACK)
    emit(socket, PEACE)
    wait(100)
    tap('도망')
    wait(100)
    tap('봐')

    const attack = { type: 'combat:attack', instanceId: 'm1' }
    expect(frames()).toEqual([attack])

    // 쉬었다 누르면 나가므로, 앞의 것은 막힌 것이다.
    wait(RAPID_PRESS_MS)
    tap('봐')
    expect(frames()).toEqual([attack, expect.anything()])
  })
})

describe('App 도망을 막지 않는 때', () => {
  it.each<[string, readonly unknown[]]>([
    ['싸움 상태를 모르면', []],
    ['싸우는 중이면', [FIGHT]],
  ])('터치 화면에서 %s 나간다', (_name, events) => {
    const { frames } = renderRoom(...events)
    expectOn()
    tap('도망')
    expect(frames()).toEqual([FLEE_FRAME])
  })

  it('끊기면 disabled다', () => {
    const { socket } = renderRoom(PEACE)
    disconnect(socket)
    expect(flee()).toBeDisabled()
    expect(flee()).not.toHaveAttribute('aria-disabled')
  })

  it.each<[string, () => void]>([
    ['주된 입력이 마우스인 좁은 창', () => viewport.setCoarse(false)],
    ['넓은 화면', () => viewport.resize(1440)],
    ['마우스로 쓰는 넓은 화면', () => (viewport.setCoarse(false), viewport.resize(1440))],
  ])('%s에서는 싸우지 않아도 나간다', (_name, change) => {
    change()
    const { frames } = renderRoom(PEACE)
    expectOn()
    tap('도망')
    expect(frames()).toEqual([FLEE_FRAME])
  })

  it('글로 친 도망은 싸우지 않아도 나간다', () => {
    const { frames } = renderRoom(PEACE)
    tap('입력')
    write('도망')
    expect(input()).toHaveValue('도망')
    fireEvent.click(button('보내기'), { detail: 1 })
    expect(frames()).toEqual([FLEE_FRAME])
  })
})
