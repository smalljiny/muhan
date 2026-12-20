import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { Mock } from 'vitest'

import { App } from './App'
import { driveToEntered, emit, makeFakeSocket } from './test/appHarness.testutil'
import { makeRoom, roomEvent } from './test/roomFixtures.testutil'
import type { SocketLike } from './transport/wsClient'

// App의 도망수치 설정 폼 배선 테스트 — App.test.tsx가 800줄 상한을 넘어 새 파일에 둔다(App.panels.test.tsx 선례).

function renderInRoom() {
  const user = userEvent.setup()
  const send = vi.fn<(data: string) => void>()
  const socket: SocketLike = { ...makeFakeSocket(), send }
  render(<App socketFactory={() => socket} />)
  driveToEntered(socket)
  emit(socket, roomEvent(makeRoom()))
  return { user, send, socket }
}

// send.mock.calls에서 주어진 type의 프레임을 찾아 파싱한다. 못 찾으면 즉시 실패시킨다.
function parsedFrame(send: Mock<(data: string) => void>, type: string): unknown {
  const frame = send.mock.calls.map((call) => call[0]).find((f) => f.includes(`"type":"${type}"`))
  expect(frame).toBeDefined()
  return JSON.parse(frame as string)
}

describe('App 도망수치 설정 폼', () => {
  it('sends character:setOption with the typed value when 설정 is clicked', async () => {
    const { user, send } = renderInRoom()

    await user.type(screen.getByLabelText('도망수치'), '30')
    await user.click(screen.getByRole('button', { name: '설정' }))

    expect(parsedFrame(send, 'character:setOption')).toEqual({
      type: 'character:setOption',
      option: 'wimpy',
      value: 30,
    })
  })

  it('omits value when 설정 is clicked with an empty input', async () => {
    const { user, send } = renderInRoom()

    await user.click(screen.getByRole('button', { name: '설정' }))

    expect(parsedFrame(send, 'character:setOption')).toEqual({
      type: 'character:setOption',
      option: 'wimpy',
    })
  })

  it('sends character:clearOption when 해제 is clicked', async () => {
    const { user, send } = renderInRoom()

    await user.click(screen.getByRole('button', { name: '해제' }))

    expect(parsedFrame(send, 'character:clearOption')).toEqual({
      type: 'character:clearOption',
      option: 'wimpy',
    })
  })

  it('logs character:options with its alignment spaces preserved', () => {
    const { socket } = renderInRoom()

    emit(socket, { type: 'character:options', wimpy: 30, familyRecall: false })

    const log = screen.getByRole('list', { name: '이벤트 로그' })
    const code = Array.from(log.querySelectorAll('code')).find((el) =>
      el.textContent?.startsWith('현재 설정 상태:'),
    )
    expect(code?.textContent).toBe('현재 설정 상태:\n  도망수치  : 30    \n  패거리귀환: 미설정')
    expect(code).toHaveStyle({ whiteSpace: 'pre-wrap' })
  })

  it('keeps 안녕히 가십시요! in the log after session:farewell and the socket close', () => {
    const { socket } = renderInRoom()

    emit(socket, { type: 'session:farewell' })
    act(() => socket.onclose?.(new CloseEvent('close')))

    const log = screen.getByRole('list', { name: '이벤트 로그' })
    expect(log).toHaveTextContent('안녕히 가십시요!')
    expect(screen.getByLabelText('연결 상태')).toHaveTextContent('disconnected')
  })

  it('disables both buttons after the socket closes', () => {
    const { socket } = renderInRoom()
    expect(screen.getByRole('button', { name: '설정' })).toBeEnabled()
    expect(screen.getByRole('button', { name: '해제' })).toBeEnabled()

    act(() => socket.onclose?.(new CloseEvent('close')))

    expect(screen.getByRole('button', { name: '설정' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '해제' })).toBeDisabled()
  })

  it('renders the options form after the action bar and before the logs', () => {
    renderInRoom()

    const bar = screen.getByRole('group', { name: '행동' })
    const form = screen.getByRole('group', { name: '도망수치 설정' })
    const log = screen.getByRole('list', { name: '이벤트 로그' })
    expect(bar.compareDocumentPosition(form) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(form.compareDocumentPosition(log) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})
