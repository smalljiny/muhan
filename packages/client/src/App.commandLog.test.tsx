import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AliasEntry } from 'shared/protocol'
import { describe, expect, it, vi } from 'vitest'

import { App } from './App'
import { driveToEntered, emit, makeFakeSocket, sentFramesOfType } from './test/appHarness.testutil'
import { openExtraInputs } from './test/extraInputs.testutil'
import { makeRoom, roomEvent } from './test/roomFixtures.testutil'
import type { SocketLike } from './transport/wsClient'

// 로그에 남는 내 명령(web-client-command-log 스펙 §3.2) — 입력줄은 친 그대로 받을 때 한 번, 버튼과 폼은 보낸 뒤에
// 남는다. 조작마다의 글은 useGameActions.test.ts가 본다.

function renderEntered(entries: AliasEntry[] = []) {
  const user = userEvent.setup()
  const send = vi.fn<(data: string) => void>()
  const socket: SocketLike = { ...makeFakeSocket(), send }
  render(<App socketFactory={() => socket} />)
  driveToEntered(socket)
  emit(socket, { type: 'alias:table', reason: 'sync', entries })
  return { user, send, socket }
}

const input = () => screen.getByLabelText('명령')
const log = () => screen.getByRole('log', { name: '기록' })
const commandTexts = () =>
  [...log().querySelectorAll('[data-command] code')].map((code) => code.textContent)

function failNextSend(send: ReturnType<typeof renderEntered>['send']): void {
  send.mockImplementationOnce(() => {
    throw new Error('보내기 실패')
  })
}

describe('App 입력줄의 명령 줄', () => {
  it('친 그대로 한 줄 남긴다', async () => {
    const { user, send } = renderEntered()

    await user.type(input(), '  사과   버려{Enter}')

    expect(commandTexts()).toEqual(['  사과   버려'])
    expect(sentFramesOfType(send, 'item:drop')).toEqual([{ type: 'item:drop', target: '사과' }])
  })

  it('명령 줄이 결과 줄보다 앞에 온다', async () => {
    const { user, send, socket } = renderEntered()
    // 보내는 도중에 결과가 와도 순서가 바뀌지 않아야 한다.
    send.mockImplementationOnce(() =>
      emit(socket, { type: 'debug:echo:result', text: '아무말대잔치' }),
    )

    await user.type(input(), '아무말대잔치{Enter}')

    const rows = within(log()).getAllByRole('listitem')
    const command = rows.findIndex((row) => row.hasAttribute('data-command'))
    const result = rows.findIndex((row) => row.dataset.eventType === 'debug:echo:result')
    expect(command).toBeGreaterThanOrEqual(0)
    expect(result).toBe(command + 1)
  })

  it('로컬에서 거부한 명령도 남긴다', async () => {
    const { user, send } = renderEntered()
    send.mockClear()

    await user.type(input(), '말{Enter}')

    expect(screen.getByRole('alert')).toHaveTextContent('뭘 말하고 싶으세요?')
    expect(send).not.toHaveBeenCalled()
    expect(commandTexts()).toEqual(['말'])
  })

  it('해석하지 못한 줄도 남긴다', async () => {
    const { user, send } = renderEntered()

    await user.type(input(), '아무말대잔치{Enter}')

    expect(sentFramesOfType(send, 'debug:echo')).toEqual([
      { type: 'debug:echo', text: '아무말대잔치' },
    ])
    expect(commandTexts()).toEqual(['아무말대잔치'])
  })

  it('줄임말은 친 글 한 줄만 남기고 펼친 조각은 남기지 않는다', async () => {
    const { user, send } = renderEntered([{ name: 'ㅂ', body: '$1 버려;$2 버려' }])

    await user.type(input(), '사과 배 ㅂ{Enter}')

    await waitFor(() => expect(sentFramesOfType(send, 'item:drop')).toHaveLength(2))
    expect(commandTexts()).toEqual(['사과 배 ㅂ'])
  })

  it.each([
    ['편지', { type: 'mail:composing', recipient: '철수' }, 'mail:send'],
    ['게시글', { type: 'board:composing' }, 'board:post'],
  ])('%s 글쓰기 줄은 남기지 않고, 끝난 뒤 친 명령은 남긴다', async (_name, composing, sent) => {
    const { user, send, socket } = renderEntered()
    emit(socket, composing)

    await user.type(input(), '사과 버려{Enter}')
    await user.type(input(), '둘째 줄{Enter}')
    await user.type(input(), '.{Enter}')
    expect(sentFramesOfType(send, sent)).toHaveLength(1)
    expect(commandTexts()).toEqual([])

    await user.type(input(), '사과 버려{Enter}')
    expect(commandTexts()).toEqual(['사과 버려'])
  })

  it('연결이 끊긴 동안 친 줄은 남기지 않는다', async () => {
    const { user, socket } = renderEntered()
    act(() => socket.onclose?.(new CloseEvent('close')))

    await user.type(input(), '사과 버려{Enter}')

    expect(commandTexts()).toEqual([])
  })

  it('빈 줄과 공백뿐인 줄은 남기지 않는다', async () => {
    const { user } = renderEntered()

    await user.type(input(), '{Enter}')
    await user.type(input(), '   {Enter}')

    expect(input()).toHaveValue('')
    expect(commandTexts()).toEqual([])
  })

  it('접속하며 스스로 보낸 명령은 남기지 않는다', () => {
    const { send } = renderEntered()

    expect(sentFramesOfType(send, 'alias:list')).toHaveLength(1)
    expect(commandTexts()).toEqual([])
  })
})

describe('App 버튼과 폼의 명령 줄', () => {
  it('방의 공격 버튼은 다시 칠 수 있는 명령을 남긴다', async () => {
    const { user, send, socket } = renderEntered()
    emit(
      socket,
      roomEvent(
        makeRoom({
          creatures: [
            { instanceId: 'm1', name: '작은 거미', level: 1 },
            { instanceId: 'm2', name: '작은 쥐', level: 1 },
          ],
        }),
      ),
    )
    const creatures = screen.getByRole('list', { name: '몬스터' })

    await user.click(within(creatures).getAllByRole('button', { name: '공격' })[1]!)

    expect(sentFramesOfType(send, 'combat:attack')).toEqual([
      { type: 'combat:attack', instanceId: 'm2' },
    ])
    expect(commandTexts()).toEqual(['작은 2 공격'])
  })

  it('보내지 못한 말은 남기지 않고 다시 보내면 한 줄 남긴다', async () => {
    const { user, send } = renderEntered()
    openExtraInputs()
    failNextSend(send)

    await user.type(screen.getByLabelText('말 입력'), '안녕{Enter}')
    expect(screen.getByText('보내지 못했습니다.')).toBeInTheDocument()
    expect(commandTexts()).toEqual([])

    await user.type(screen.getByLabelText('말 입력'), '{Enter}')
    expect(commandTexts()).toEqual(['안녕 말'])
  })

  it('보내지 못한 주문은 남기지 않고 다시 보내면 한 줄 남긴다', async () => {
    const { user, send } = renderEntered()
    openExtraInputs()
    failNextSend(send)

    await user.type(screen.getByLabelText('주문명'), '회복{Enter}')
    expect(screen.getByText('보내지 못했습니다.')).toBeInTheDocument()
    expect(commandTexts()).toEqual([])

    await user.type(screen.getByLabelText('주문명'), '{Enter}')
    expect(commandTexts()).toEqual(['회복 주문'])
  })
})
