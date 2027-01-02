import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { App } from './App'
import { driveToEntered, makeFakeSocket } from './test/appHarness.testutil'
import { noticeTexts } from './test/noticeRows.testutil'
import type { SocketLike } from './transport/wsClient'

// 명령 입력란 → interpretCommandLine → 아이템 명령·로컬 거부·debug:echo 분기(#264 G4).
// App.test.tsx가 800줄 상한을 넘어 새 파일에 둔다(선례: App.drop.test.tsx).

function renderEntered() {
  const user = userEvent.setup()
  const send = vi.fn<(data: string) => void>()
  const socket: SocketLike = { ...makeFakeSocket(), send }
  render(<App socketFactory={() => socket} />)
  driveToEntered(socket)
  send.mockClear()
  return { user, send }
}

function sentFrames(send: ReturnType<typeof vi.fn>): unknown[] {
  return send.mock.calls.map((call) => JSON.parse(String(call[0])) as unknown)
}

function commandInput(): HTMLElement {
  return screen.getByLabelText('명령')
}

describe('App 명령 입력란 해석', () => {
  it.each([
    ['사과 버려', { type: 'item:drop', target: '사과' }],
    ['100냥 버려', { type: 'item:dropGold', amount: 100 }],
    ['모두 버려', { type: 'item:drop', all: true }],
    ['사과 보따리 넣어', { type: 'item:put', target: '사과', containerTarget: '보따리' }],
    ['보따리 사과 꺼내', { type: 'item:take', target: '사과', containerTarget: '보따리' }],
    ['모든사과 주워', { type: 'item:get', all: true, target: '사과' }],
    ['사과 2 버려', { type: 'item:drop', target: '사과', ordinal: 2 }],
  ])('%s 입력은 아이템 명령 프레임 하나를 보낸다', async (line, expected) => {
    const { user, send } = renderEntered()

    await user.type(commandInput(), `${line}{Enter}`)

    expect(sentFrames(send)).toEqual([expected])
  })

  it.each([['hello'], ['Hello']])('%s 입력은 원문 그대로 debug:echo로 보낸다', async (line) => {
    const { user, send } = renderEntered()

    await user.type(commandInput(), `${line}{Enter}`)

    expect(sentFrames(send)).toEqual([{ type: 'debug:echo', text: line }])
  })

  it('버려 입력은 프레임 없이 로그에 원본 문구를 보인다', async () => {
    const { user, send } = renderEntered()

    await user.type(commandInput(), '버려{Enter}')

    expect(send).not.toHaveBeenCalled()
    expect(noticeTexts()).toEqual(['무엇을 버리실려구요?'])
  })

  it('해석하다 난 거절은 전투 탭의 로그에도 `알림` 줄로 한 번 남는다', async () => {
    const { user } = renderEntered()
    await user.click(screen.getByRole('button', { name: '전투' }))
    await user.type(commandInput(), '버려{Enter}')

    const text = within(screen.getByRole('log')).getByText('무엇을 버리실려구요?')
    expect(text.closest('li')).toHaveTextContent('알림 무엇을 버리실려구요?')
  })

  it('제출 뒤 입력란을 비운다', async () => {
    const { user } = renderEntered()

    await user.type(commandInput(), '사과 버려{Enter}')

    expect(commandInput()).toHaveValue('')
  })
})
