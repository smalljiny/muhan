import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useLayoutEffect } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { App } from './App'
import {
  driveToEntered,
  driveToResumed,
  driveToSelecting,
  emit,
  makeFakeSocket,
} from './test/appHarness.testutil'
import { openExtraInputs } from './test/extraInputs.testutil'
import type { SocketLike } from './transport/wsClient'

// App 글자 크기 연결 테스트(web-client-text-size 스펙 §3.2) — 고른 크기가 <html>에 바로 달리고, 접속 화면과
// 재접속한 화면에도 남는지 본다.

const STORAGE_KEY = 'muhan:textSize:v1'

const attribute = () => document.documentElement.getAttribute('data-text-size')
const group = () => screen.getByRole('group', { name: '글자 크기' })
const radio = (name: string) => within(group()).getByRole('radio', { name })

function renderApp() {
  const sockets: SocketLike[] = []
  const view = render(
    <App
      socketFactory={() => {
        const socket = makeFakeSocket()
        sockets.push(socket)
        return socket
      }}
    />,
  )
  const latest = () => {
    const socket = sockets.at(-1)
    if (socket === undefined) throw new Error('소켓이 없다')
    return socket
  }
  return { user: userEvent.setup(), latest, unmount: view.unmount }
}

function renderEntered() {
  const app = renderApp()
  driveToEntered(app.latest())
  openExtraInputs()
  return app
}

function disconnect(socket: SocketLike): void {
  act(() => socket.onclose?.(new CloseEvent('close')))
}

// 전역 셋업의 localStorage.clear()보다 먼저 돌아, 바꿔 둔 localStorage를 되돌린다.
afterEach(() => {
  vi.restoreAllMocks()
  document.documentElement.removeAttribute('data-text-size')
})

describe('App 글자 크기', () => {
  it('추가 입력 안, 채널 표시 아래에 있고 보통으로 시작한다', () => {
    renderEntered()

    const channels = screen.getByRole('group', { name: '채널 표시' })
    expect(channels.nextElementSibling).toBe(group())
    expect(group().closest('details')).toContainElement(screen.getByText('추가 입력'))
    expect(radio('보통')).toBeChecked()
    expect(attribute()).toBeNull()
  })

  it('고르면 속성이 바로 바뀌고 보통을 고르면 없어진다', async () => {
    const { user } = renderEntered()

    await user.click(radio('크게'))
    expect(radio('크게')).toBeChecked()
    expect(attribute()).toBe('large')

    await user.click(radio('더 크게'))
    expect(attribute()).toBe('larger')

    await user.click(radio('보통'))
    expect(attribute()).toBeNull()
  })

  it('고른 크기를 저장하고 다시 열면 접속 화면부터 복원한다', async () => {
    const first = renderEntered()
    await first.user.click(radio('더 크게'))
    expect(localStorage.getItem(STORAGE_KEY)).toBe('larger')
    first.unmount()
    document.documentElement.removeAttribute('data-text-size')

    const { latest } = renderApp()
    driveToSelecting(latest())
    expect(screen.queryByRole('log', { name: '기록' })).toBeNull()
    expect(attribute()).toBe('larger')

    emit(latest(), { type: 'session:entered', characterId: 'c1' })
    openExtraInputs()
    expect(radio('더 크게')).toBeChecked()
    expect(attribute()).toBe('larger')
  })

  it('첫 화면을 그리기 전에 속성을 단다', () => {
    localStorage.setItem(STORAGE_KEY, 'large')
    const seen: (string | null)[] = []
    // layout effect는 화면을 그리기 전에, 형제의 순서대로 돈다. useEffect로 단 속성은 이때 아직 없다.
    function BeforePaint() {
      useLayoutEffect(() => {
        seen.push(attribute())
      }, [])
      return null
    }

    render(
      <>
        <App socketFactory={makeFakeSocket} />
        <BeforePaint />
      </>,
    )

    expect(seen).toEqual(['large'])
  })

  it('연결이 끊겨도 고를 수 있다', async () => {
    const { user, latest } = renderEntered()
    disconnect(latest())
    expect(screen.getByRole('button', { name: '도망' })).toBeDisabled()

    for (const option of within(group()).getAllByRole('radio')) expect(option).toBeEnabled()
    await user.click(radio('크게'))

    expect(radio('크게')).toBeChecked()
    expect(attribute()).toBe('large')
  })

  it('저장소를 못 써도 고른 크기는 재접속한 뒤에 남는다', async () => {
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError')
    })
    const { user, latest } = renderEntered()
    await user.click(radio('더 크게'))
    const before = group()
    const closed = latest()

    disconnect(closed)
    await user.click(screen.getByRole('button', { name: '재연결' }))
    expect(latest()).not.toBe(closed)
    driveToResumed(latest())
    openExtraInputs()

    expect(group()).not.toBe(before)
    expect(radio('더 크게')).toBeChecked()
    expect(attribute()).toBe('larger')
  })
})
