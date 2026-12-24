import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { App } from './App'
import { driveToEntered, driveToResumed, emit, makeFakeSocket } from './test/appHarness.testutil'
import { EVENT_LOG_LIMIT, type SocketLike } from './transport/wsClient'

// 처음 들어온 사람의 안내(docs/specs/transport-shell.md 「처음 들어온 사람의 안내」) — 처음 보이고, 닫으면 다시 나오지 않는지 본다.

// 공용 하네스는 닫은 상태로 시작한다. 여기서는 처음 온 브라우저로 되돌린다.
beforeEach(() => localStorage.clear())
afterEach(() => {
  vi.restoreAllMocks()
})

function renderEntered() {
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
  const latest = () => sockets.at(-1)!
  driveToEntered(latest())
  return { user: userEvent.setup(), latest, unmount: view.unmount }
}

const gameLog = () => screen.getByRole('log', { name: '기록' })
const steps = () => screen.queryByRole('region', { name: '처음 오셨나요?' })
const dismissButton = () => screen.getByRole('button', { name: '다시 보지 않기' })
const disconnect = (socket: SocketLike) => act(() => socket.onclose?.(new CloseEvent('close')))

describe('App 처음 들어온 사람의 안내', () => {
  it('닫은 적이 없으면 기본 명령 다섯 줄이 로그에 보인다', () => {
    renderEntered()

    expect(gameLog()).toContainElement(steps())
    expect(within(gameLog()).getAllByRole('term')).toHaveLength(5)
  })

  it('저장한 값이 깨졌으면 보인다', () => {
    localStorage.setItem('muhan:firstSteps:dismissed:v1', '{')
    renderEntered()
    expect(steps()).toBeInTheDocument()
  })

  it('닫으면 바로 사라지고 초점이 로그로 가며, 다시 마운트해도 나오지 않는다', async () => {
    const { user, unmount } = renderEntered()

    await user.click(dismissButton())
    expect(steps()).toBeNull()
    expect(gameLog()).toHaveFocus()

    unmount()
    renderEntered()
    expect(gameLog()).toBeInTheDocument()
    expect(steps()).toBeNull()
  })

  it('저장하지 못해도 재접속한 뒤에 나오지 않는다', async () => {
    const { user, latest } = renderEntered()
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    await user.click(dismissButton())
    expect(setItem).toHaveBeenCalledOnce()
    const before = gameLog()

    disconnect(latest())
    await user.click(screen.getByRole('button', { name: '재연결' }))
    driveToResumed(latest())

    expect(gameLog()).not.toBe(before)
    expect(steps()).toBeNull()
  })

  it('기록이 상한을 넘어도 첫 항목으로 남는다', () => {
    const { latest } = renderEntered()

    for (let i = 0; i <= EVENT_LOG_LIMIT; i++) emit(latest(), { type: 'mail:waiting' })

    const items = within(gameLog()).getAllByRole('listitem')
    expect(items).toHaveLength(EVENT_LOG_LIMIT + 1)
    expect(items[0]).toContainElement(steps())
  })

  it('연결이 끊겨도 닫을 수 있다', async () => {
    const { user, latest } = renderEntered()
    disconnect(latest())

    await user.click(dismissButton())

    expect(steps()).toBeNull()
  })

  it('글을 쓰는 중에도 닫을 수 있고 쓰던 글이 남는다', async () => {
    const { user, latest } = renderEntered()
    emit(latest(), { type: 'mail:composing', recipient: '철수' })
    await user.type(screen.getByRole('textbox', { name: '내용' }), '안부')

    await user.click(dismissButton())

    expect(steps()).toBeNull()
    expect(screen.getByRole('textbox', { name: '내용' })).toHaveValue('안부')
  })
})
