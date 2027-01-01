import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { App } from './App'
import { alignClocks } from './test/alignedClock.testutil'
import { driveToEntered, emit, makeFakeSocket } from './test/appHarness.testutil'
import { lineTexts } from './test/optionsTable.testutil'
import { makeRoom, roomEvent } from './test/roomFixtures.testutil'
import { stubViewport } from './test/viewport.testutil'
import type { SocketLike } from './transport/wsClient'

// 받은 편지의 `편지 지우기`와 묻는 줄(mail-delete-button 스펙 §3.3) — 나가는 프레임, 로그의 글, 못 쓰는 때, 초점.
// 로그를 내리는 만큼은 GameLog.mailDelete.test.tsx가, 실제 배치는 e2e/mailDelete.spec.ts가 본다.

const letter = (id: string) => ({ id, sender: '나래', sentAt: 0, lines: [`${id}의 글`] })
const lettersOf = (...ids: readonly string[]) => ({
  type: 'mail:letters',
  letters: ids.map(letter),
})
const THREE = lettersOf('l1', 'l2', 'l3')
const DELETE_THREE = { type: 'mail:delete', letterIds: ['l1', 'l2', 'l3'] }
const OFFICE = 1
const ELSEWHERE = 2
const SPOT = { clientX: 300, clientY: 500 }

beforeEach(() => {
  stubViewport(1440)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

alignClocks(1_000_000)

function renderInOffice(...events: readonly unknown[]) {
  const send = vi.fn<(data: string) => void>()
  const socket: SocketLike = { ...makeFakeSocket(), send }
  render(<App socketFactory={() => socket} />)
  driveToEntered(socket)
  const enter = (roomId: number) => emit(socket, roomEvent(makeRoom({ roomId })))
  enter(OFFICE)
  for (const event of events) emit(socket, event)
  send.mockClear()
  const frames = () => send.mock.calls.map(([data]) => JSON.parse(data) as unknown)
  return { socket, send, enter, frames }
}

const gameLog = () => screen.getByRole('log', { name: '기록' })
const askButtons = () => within(gameLog()).getAllByRole('button', { name: '편지 지우기' })
const askButton = (index = -1) => askButtons().at(index) as HTMLElement
const lines = () => within(gameLog()).queryAllByRole('group', { name: '편지 지우기' })
const inLine = (name: string) => within(lines().at(-1) as HTMLElement).getByRole('button', { name })
const commandTexts = () =>
  [...gameLog().querySelectorAll('[data-command] code')].map((code) => code.textContent)
const wait = (ms: number) => vi.setSystemTime(Date.now() + ms)
/** 읽고 나서 마우스로 누른다. */
const press = (button: HTMLElement) => {
  wait(1000)
  button.focus()
  fireEvent.click(button, { detail: 1, ...SPOT })
}

describe('App 편지 지우기', () => {
  it.each([
    [1, ['l1'], '이 편지를 지울까요? 되살릴 수 없습니다.'],
    [3, ['l1', 'l2', 'l3'], '위의 편지 3통을 지울까요? 되살릴 수 없습니다.'],
  ])('%i통: 버튼은 하나이고, 묻는 글의 편지를 지우기를 눌러야 보낸다', (_count, ids, text) => {
    const { frames } = renderInOffice(lettersOf(...ids))
    expect(askButtons()).toHaveLength(1)
    expect(askButton()).toHaveAttribute('aria-expanded', 'false')
    expect(lines()).toEqual([])

    press(askButton())
    expect(askButton()).toHaveAttribute('aria-expanded', 'true')
    expect(lines()).toHaveLength(1)
    expect(lines()[0]).toHaveTextContent(text)
    expect(
      within(lines()[0] as HTMLElement)
        .getAllByRole('button')
        .map((it) => it.textContent),
    ).toEqual(['지우기', '그만두기'])
    expect(frames()).toEqual([])
    expect(commandTexts()).toEqual([])

    press(inLine('지우기'))
    expect(frames()).toEqual([{ type: 'mail:delete', letterIds: ids }])
    expect(commandTexts()).toEqual(['편지삭제'])
    expect(lines()).toEqual([])
    expect(askButton()).toHaveAttribute('aria-expanded', 'false')
  })

  it('열린 채 다시 누르면 그대로다', () => {
    const { frames } = renderInOffice(THREE)
    press(askButton())
    press(askButton())

    expect(lines()).toHaveLength(1)
    expect(frames()).toEqual([])
  })

  it('그만두기는 보내지 않고 줄을 닫으며 초점을 편지 지우기로 옮긴다', () => {
    const { frames } = renderInOffice(THREE)
    press(askButton())
    press(inLine('그만두기'))

    expect(lines()).toEqual([])
    expect(askButton()).toHaveFocus()
    expect(frames()).toEqual([])
    expect(commandTexts()).toEqual([])
  })

  it('지운 뒤 초점은 편지 지우기에 있고, 편지의 글과 버튼이 로그에 남는다', () => {
    const { socket } = renderInOffice(THREE)
    const focus = vi.spyOn(askButton(), 'focus')
    press(askButton())
    press(inLine('지우기'))
    emit(socket, { type: 'mail:deleted' })

    expect(askButton()).toHaveFocus()
    expect(askButton()).toBeEnabled()
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: true })
    expect(lineTexts().at(-1)).toBe('편지가 삭제되었습니다.')
    for (const id of ['l1', 'l2', 'l3']) {
      expect(within(gameLog()).getByText(`${id}의 글`)).toBeInTheDocument()
    }
    expect(within(gameLog()).getAllByRole('button', { name: '나래에게 답장 쓰기' })).toHaveLength(3)
  })

  it('항목마다 제 편지만 지우고 줄의 상태도 따로다', () => {
    const { frames } = renderInOffice(lettersOf('a1'), lettersOf('b1', 'b2'))
    press(askButton(0))
    expect(askButtons().map((it) => it.getAttribute('aria-expanded'))).toEqual(['true', 'false'])
    expect(lines()[0]).toHaveTextContent('이 편지를')

    press(inLine('지우기'))

    expect(frames()).toEqual([{ type: 'mail:delete', letterIds: ['a1'] }])
  })

  it('이어서 누른 지우기는 한 번만 나간다', () => {
    const { frames } = renderInOffice(THREE)
    press(askButton())
    wait(1000)
    const button = inLine('지우기')
    fireEvent.click(button, { detail: 1, ...SPOT })
    fireEvent.click(button, { detail: 1, ...SPOT })

    expect(frames()).toEqual([DELETE_THREE])
  })

  it('보내지 못하면 줄과 초점이 남고 로그가 움직이지 않는다', () => {
    const { send, frames } = renderInOffice(THREE)
    press(askButton())
    gameLog().scrollTop = 50
    send.mockImplementation(() => {
      throw new Error('보내기 실패')
    })
    press(inLine('지우기'))

    expect(lines()).toHaveLength(1)
    expect(inLine('지우기')).toHaveFocus()
    expect(gameLog().scrollTop).toBe(50)
    expect(commandTexts()).toEqual([])

    send.mockReset()
    press(inLine('지우기'))
    expect(frames()).toEqual([DELETE_THREE])
    expect(gameLog().scrollTop).toBe(0)
  })

  it('다른 방에서는 지우기와 편지 지우기가 듣지 않고, 그만두기는 줄을 닫는다', () => {
    const { enter, frames } = renderInOffice(THREE)
    press(askButton())
    enter(ELSEWHERE)
    for (const button of [askButton(), inLine('지우기')]) {
      expect(button).toHaveAttribute('aria-disabled', 'true')
      expect(button).toBeEnabled()
      expect(button.tabIndex).toBe(-1)
    }

    press(inLine('지우기'))
    expect(frames()).toEqual([])
    expect(lines()).toHaveLength(1)

    press(inLine('그만두기'))
    expect(lines()).toEqual([])
    expect(askButton()).toHaveFocus()

    press(askButton())
    expect(lines()).toEqual([])
  })

  it.each([
    ['미연결', (socket: SocketLike) => act(() => socket.onclose?.(new CloseEvent('close')))],
    [
      '글을 쓰는 중',
      (socket: SocketLike) => emit(socket, { type: 'mail:composing', recipient: '나래' }),
    ],
  ])('%s이면 지우기는 disabled이고, 그만두기는 줄을 닫는다', (_name, block) => {
    const { socket, frames } = renderInOffice(THREE)
    press(askButton())
    block(socket)
    expect(askButton()).toBeDisabled()
    expect(inLine('지우기')).toBeDisabled()

    press(inLine('지우기'))
    expect(frames()).toEqual([])
    expect(lines()).toHaveLength(1)

    expect(inLine('그만두기')).toBeEnabled()
    press(inLine('그만두기'))
    expect(lines()).toEqual([])
  })

  it('앞선 항목에서는 그만두기에만 Tab으로 간다', () => {
    renderInOffice(THREE, lettersOf('b1'))
    press(askButton(0))

    expect(askButtons().map((it) => it.tabIndex)).toEqual([-1, 0])
    expect(inLine('지우기').tabIndex).toBe(-1)
    expect(inLine('그만두기').tabIndex).toBe(0)
  })

  it('700ms 안에 같은 자리에 온 다른 버튼의 누름을 막는다', () => {
    const { frames } = renderInOffice(THREE)
    press(askButton())
    wait(300)
    fireEvent.click(inLine('지우기'), { detail: 1, ...SPOT })
    expect(frames()).toEqual([])
    wait(300)
    fireEvent.click(inLine('그만두기'), { detail: 1, ...SPOT })
    expect(lines()).toHaveLength(1)

    press(inLine('지우기'))
    expect(frames()).toEqual([DELETE_THREE])
  })

  describe('항목 둘의 묻는 줄을 모두 열었을 때', () => {
    // 누르면 로그가 바닥으로 내려가, 아래 항목의 버튼이 누르던 자리로 올 수 있다.
    const openBoth = () => {
      const game = renderInOffice(lettersOf('a1'), lettersOf('b1', 'b2'))
      press(askButton(0))
      press(askButton(1))
      const [above, below] = lines().map((line) =>
        within(line).getByRole('button', { name: '지우기' }),
      ) as [HTMLElement, HTMLElement]
      const reply = within(gameLog()).getAllByRole('button', { name: '나래에게 답장 쓰기' })[0]
      return { ...game, above, below, reply: reply as HTMLElement }
    }
    const DELETE_ABOVE = { type: 'mail:delete', letterIds: ['a1'] }
    const DELETE_BELOW = { type: 'mail:delete', letterIds: ['b1', 'b2'] }
    const tap = (button: HTMLElement, spot = SPOT) =>
      fireEvent.click(button, { detail: 1, ...spot })

    it('위의 지우기에 이어 그 자리로 온 아래의 지우기를 막는다', () => {
      const { above, below, frames } = openBoth()
      press(above)
      wait(300)
      tap(below)

      expect(frames()).toEqual([DELETE_ABOVE])
      expect(lines()).toHaveLength(1)
    })

    it('위의 답장 쓰기에 이어 그 자리로 온 아래의 지우기를 막는다', () => {
      const { reply, below, frames } = openBoth()
      press(reply)
      wait(300)
      tap(below)

      expect(frames()).toEqual([{ type: 'mail:compose', recipient: '나래' }])
      expect(lines()).toHaveLength(2)
    })

    it('더블클릭으로 버린 누름도 막는 시간을 늘린다', () => {
      const { above, below, frames } = openBoth()
      press(above)
      wait(450)
      fireEvent.click(below, { detail: 2, ...SPOT })
      wait(510)
      tap(below)

      expect(frames()).toEqual([DELETE_ABOVE])
    })

    it.each([
      ['같은 답장 쓰기', 0],
      ['그 자리로 온 아래의 답장 쓰기', 1],
    ])('더블클릭으로 버린 %s의 누름도 막는 시간을 늘린다', (_name, index) => {
      const { reply, below, frames } = openBoth()
      const second = within(gameLog()).getAllByRole('button', { name: '나래에게 답장 쓰기' })[index]
      press(reply)
      wait(450)
      fireEvent.click(second as HTMLElement, { detail: 2, ...SPOT })
      wait(510)
      tap(below)

      expect(frames()).toEqual([{ type: 'mail:compose', recipient: '나래' }])
    })

    // 처음부터 통과하는 회귀 시험이다.
    it.each([
      ['700ms가 지나면', 700, SPOT],
      ['자리가 멀면', 300, { ...SPOT, clientY: SPOT.clientY - 24 }],
    ])('%s 아래의 지우기도 나간다', (_name, ms, spot) => {
      const { above, below, frames } = openBoth()
      press(above)
      wait(ms)
      tap(below, spot)

      expect(frames()).toEqual([DELETE_ABOVE, DELETE_BELOW])
    })
  })

  // 처음부터 통과하는 회귀 시험이다.
  it('같은 답장 쓰기를 이어 누르면 전처럼 거듭 나간다', () => {
    const { frames } = renderInOffice(lettersOf('a1'))
    const reply = within(gameLog()).getByRole('button', { name: '나래에게 답장 쓰기' })
    press(reply)
    wait(300)
    fireEvent.click(reply, { detail: 1, ...SPOT })

    expect(frames()).toHaveLength(2)
  })

  it('브라우저가 이어서 누른 것으로 센 click은 자리가 달라도 지우지 않는다', () => {
    const { frames } = renderInOffice(THREE)
    press(askButton())
    wait(1000)
    fireEvent.click(inLine('지우기'), { detail: 2, ...SPOT })

    expect(frames()).toEqual([])
    expect(lines()).toHaveLength(1)
  })

  it('누르고 있는 Enter는 세 버튼에서 모두 막힌다', () => {
    renderInOffice(THREE)
    press(askButton())

    for (const button of [askButton(), inLine('지우기'), inLine('그만두기')]) {
      expect(fireEvent.keyDown(button, { key: 'Enter', repeat: true })).toBe(false)
      expect(fireEvent.keyDown(button, { key: 'Enter' })).toBe(true)
    }
  })

  it('탭을 바꿨다 돌아오면 줄이 닫혀 있다', () => {
    renderInOffice(THREE)
    press(askButton())
    const tabs = screen.getByRole('group', { name: '보기' })
    fireEvent.click(within(tabs).getByRole('button', { name: /^대화/ }))
    fireEvent.click(within(tabs).getByRole('button', { name: '전체' }))

    expect(askButton()).toHaveAttribute('aria-expanded', 'false')
    expect(lines()).toEqual([])
  })
})
