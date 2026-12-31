import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { Mock } from 'vitest'

import { App } from './App'
import { driveToEntered, emit, makeFakeSocket } from './test/appHarness.testutil'
import { noticeTexts } from './test/noticeRows.testutil'
import { makeRoom, roomEvent } from './test/roomFixtures.testutil'
import type { SocketLike } from './transport/wsClient'

// App 명령 입력란의 채팅 동사 배선 테스트(chat-channels-and-tell Story 9) — App.test.tsx가 800줄 상한을
// 넘어 새 파일에 둔다(App.options.test.tsx 선례). 해석한 채팅 프레임 송신과 로컬 거부의 줄을 본다.

function renderInRoom() {
  const user = userEvent.setup()
  const send = vi.fn<(data: string) => void>()
  const socket: SocketLike = { ...makeFakeSocket(), send }
  render(<App socketFactory={() => socket} />)
  driveToEntered(socket)
  emit(socket, roomEvent(makeRoom()))
  send.mockClear()
  return { user, send }
}

function sentFrames(send: Mock<(data: string) => void>): unknown[] {
  return send.mock.calls.map((call) => JSON.parse(call[0]) as unknown)
}

describe('App 명령 입력란 채팅 동사', () => {
  it.each([
    ['안녕 잡담', { type: 'chat:global', channel: 'broadcast', text: '안녕' }],
    ['철수 안녕 얘기', { type: 'chat:tell', target: '철수', text: '안녕' }],
  ])('%s 입력은 해석한 채팅 프레임 하나를 보낸다', async (line, expected) => {
    const { user, send } = renderInRoom()

    await user.type(screen.getByLabelText('명령'), `${line}{Enter}`)

    expect(sentFrames(send)).toEqual([expected])
  })

  it('빈 본문 잡담은 프레임 없이 로그에 원본 문구를 보인다', async () => {
    const { user, send } = renderInRoom()

    await user.type(screen.getByLabelText('명령'), '잡담{Enter}')

    expect(send).not.toHaveBeenCalled()
    expect(noticeTexts()).toEqual(['무슨 말을 하시려구요?'])
  })
})
