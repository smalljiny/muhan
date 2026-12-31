import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { Mock } from 'vitest'

import { App } from './App'
import { driveToEntered, emit, makeFakeSocket } from './test/appHarness.testutil'
import { noticeTexts } from './test/noticeRows.testutil'
import { makeRoom, roomEvent } from './test/roomFixtures.testutil'
import type { SocketLike } from './transport/wsClient'

// 명령 입력란의 계정 명령(설정·해제·끝) 송신·로컬 거부와 작별 문구.

function renderInRoom() {
  const user = userEvent.setup()
  const send = vi.fn<(data: string) => void>()
  const socket: SocketLike = { ...makeFakeSocket(), send }
  render(<App socketFactory={() => socket} />)
  driveToEntered(socket)
  emit(socket, roomEvent(makeRoom()))
  return { user, send, socket }
}

describe('App 작별', () => {
  it('keeps 안녕히 가십시요! in the log after session:farewell and the socket close', () => {
    const { socket } = renderInRoom()

    emit(socket, { type: 'session:farewell' })
    act(() => socket.onclose?.(new CloseEvent('close')))

    const log = screen.getByRole('log', { name: '기록' })
    expect(log).toHaveTextContent('안녕히 가십시요!')
    expect(screen.getByLabelText('연결 상태')).toHaveTextContent('끊김')
  })
})

describe('App 명령 입력란 계정 명령', () => {
  function sentFrames(send: Mock<(data: string) => void>): unknown[] {
    return send.mock.calls.map((call) => JSON.parse(call[0]) as unknown)
  }

  it.each([
    ['도망수치 30 설정', { type: 'character:setOption', option: 'wimpy', value: 30 }],
    ['끝', { type: 'session:quit' }],
  ])('%s 입력은 해석한 프레임 하나를 보낸다', async (line, expected) => {
    const { user, send } = renderInRoom()
    send.mockClear()

    await user.type(screen.getByLabelText('명령'), `${line}{Enter}`)

    expect(sentFrames(send)).toEqual([expected])
  })

  it('해제 입력은 프레임 없이 로그에 도움말 문구를 보인다', async () => {
    const { user, send } = renderInRoom()
    send.mockClear()

    await user.type(screen.getByLabelText('명령'), '해제{Enter}')

    expect(send).not.toHaveBeenCalled()
    expect(noticeTexts()).toEqual(['[해제 도움말]이라고 치시면 모든 설정사항들을 볼 수 있습니다.'])
  })
})
