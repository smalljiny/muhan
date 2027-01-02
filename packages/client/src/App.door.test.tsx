import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { App } from './App'
import { driveToEntered, emit, makeFakeSocket, sentFramesOfType } from './test/appHarness.testutil'
import { noticeTexts } from './test/noticeRows.testutil'
import type { SocketLike } from './transport/wsClient'

// 명령 입력란 문 명령 → world:door 프레임 → 결과·관찰 로그 문구 흐름(#272 G6·T10.3).
// App.itemUse.test.tsx·App.commandLine.test.tsx 선례를 따른다.

function renderEntered() {
  const user = userEvent.setup()
  const send = vi.fn<(data: string) => void>()
  const socket: SocketLike = { ...makeFakeSocket(), send }
  render(<App socketFactory={() => socket} />)
  driveToEntered(socket)
  send.mockClear()
  return { user, send, socket }
}

function commandInput(): HTMLElement {
  return screen.getByLabelText('명령')
}

describe('App 문 명령 입력', () => {
  it.each([
    ['문 열어', { type: 'world:door', action: 'open', exit: '문' }],
    ['문 닫아', { type: 'world:door', action: 'close', exit: '문' }],
    ['문 열쇠 풀어', { type: 'world:door', action: 'unlock', exit: '문', key: '열쇠' }],
    [
      '문 열쇠 2 잠궈',
      { type: 'world:door', action: 'lock', exit: '문', key: '열쇠', keyOrdinal: 2 },
    ],
    ['문 2 따', { type: 'world:door', action: 'pick', exit: '문', exitOrdinal: 2 }],
  ])('%s 입력은 world:door 프레임 하나를 보낸다', async (line, expected) => {
    const { user, send } = renderEntered()

    await user.type(commandInput(), `${line}{Enter}`)

    expect(sentFramesOfType(send, 'world:door')).toEqual([expected])
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('본인 결과를 받으면 로그에 원문 열기 문구가 보인다', async () => {
    const { user, socket } = renderEntered()

    await user.type(commandInput(), '문 열어{Enter}')
    emit(socket, { type: 'world:doorResult', action: 'open', exit: '문', succeeded: true })

    expect(screen.getByText('당신은 문쪽 출구를 열었습니다.')).toBeInTheDocument()
  })

  it('관찰 통지를 받으면 로그에 행위자 문구가 보인다', () => {
    const { socket } = renderEntered()

    emit(socket, {
      type: 'world:doorObserved',
      action: 'pick',
      actor: { characterId: 'c2', name: '무한도사' },
      exit: '문',
      phase: 'attempt',
    })

    expect(screen.getByText('무한도사가 문쪽 출구를 따려고 합니다.')).toBeInTheDocument()
  })

  it('범위 밖 출구 서수는 프레임 없이 로그에 원문을 보인다', async () => {
    const { user, send } = renderEntered()

    await user.type(commandInput(), '문 0 따{Enter}')

    expect(send).not.toHaveBeenCalled()
    expect(noticeTexts()).toEqual(['그런건 여기 없습니다.'])
  })
})
