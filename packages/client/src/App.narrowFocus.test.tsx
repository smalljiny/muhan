import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { App } from './App'
import { driveToEntered, emit, makeFakeSocket } from './test/appHarness.testutil'
import { makeRoom, roomEvent } from './test/roomFixtures.testutil'
import { stubViewport, type FakeViewport } from './test/viewport.testutil'

// 초점이 있던 버튼이 사라지거나 가려질 때 초점이 문서 처음으로 돌아가지 않는지 본다.

const PHONE = 390
const DESKTOP = 1440

let viewport: FakeViewport

beforeEach(() => {
  viewport = stubViewport(PHONE)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function renderRoom() {
  const socket = makeFakeSocket()
  render(<App socketFactory={() => socket} />)
  driveToEntered(socket)
  emit(socket, roomEvent(makeRoom({ exits: ['동', '북'] })))
  return socket
}

const exitGroup = () => screen.getByRole('group', { name: '이동' })

describe('App 출구 줄의 초점', () => {
  it.each([
    ['다른 출구만 있는 방', makeRoom({ roomId: 2, exits: ['남'] })],
    ['출구가 없는 방', makeRoom({ roomId: 2, exits: [] })],
    ['가려진 방', makeRoom({ roomId: 2, exits: [], obscured: 'dark' })],
  ])('누른 출구가 사라지면 출구 자리에 초점을 둔다: %s', async (_name, next) => {
    const user = userEvent.setup()
    const socket = renderRoom()
    await user.click(screen.getByRole('button', { name: '동' }))

    emit(socket, roomEvent(next))

    expect(exitGroup()).toHaveFocus()
    await user.tab()
    expect(exitGroup()).not.toHaveFocus()
    expect(document.body).not.toHaveFocus()
  })

  it('옮긴 방에도 같은 출구가 있으면 순서가 달라도 초점이 남는다', async () => {
    const user = userEvent.setup()
    const socket = renderRoom()
    await user.click(screen.getByRole('button', { name: '동' }))

    emit(socket, roomEvent(makeRoom({ roomId: 2, exits: ['북', '동'] })))

    expect(screen.getByRole('button', { name: '동' })).toHaveFocus()
  })
})

describe('App 화면 폭이 바뀔 때의 초점', () => {
  it('패널 안에 초점을 둔 채 좁아지면 그 패널을 여는 버튼으로 옮긴다', () => {
    viewport.resize(DESKTOP)
    renderRoom()
    const room = screen.getByRole('region', { name: '방' })
    act(() => within(room).getByRole('button', { name: /^북,/ }).focus())

    viewport.resize(PHONE)

    expect(screen.getByRole('button', { name: '방' })).toHaveFocus()
  })

  it.each([
    ['방', 'room-panel'],
    ['나 · 소지품', 'self-panel'],
  ])('%s 버튼에 초점을 둔 채 넓어지면 그 패널로 옮긴다', (name, id) => {
    renderRoom()
    act(() => screen.getByRole('button', { name }).focus())

    viewport.resize(DESKTOP)

    expect(document.activeElement?.id).toBe(id)
  })

  it('출구 줄에 초점을 둔 채 넓어지면 방 패널로 옮긴다', () => {
    renderRoom()
    act(() => screen.getByRole('button', { name: '동' }).focus())

    viewport.resize(DESKTOP)

    expect(document.activeElement?.id).toBe('room-panel')
  })

  const mapButton = () => screen.getByRole('button', { name: '지도' })

  it('출구 줄의 `지도`에 초점을 둔 채 넓어지면 방 패널의 `지도`로, 다시 좁아지면 출구 줄로 옮긴다', () => {
    renderRoom()
    act(() => mapButton().focus())

    viewport.resize(DESKTOP)
    expect(document.getElementById('room-panel')).toContainElement(mapButton())
    expect(mapButton()).toHaveFocus()

    viewport.resize(PHONE)
    expect(exitGroup()).toContainElement(mapButton())
    expect(mapButton()).toHaveFocus()
  })

  it('방 패널의 `지도`에 초점을 둔 채 넓어지면 그대로고, 거기서 좁아지면 출구 줄로 옮긴다', async () => {
    const user = userEvent.setup()
    renderRoom()
    await user.click(screen.getByRole('button', { name: '방' }))
    act(() => mapButton().focus())

    viewport.resize(DESKTOP)
    expect(mapButton()).toHaveFocus()

    viewport.resize(PHONE)
    expect(exitGroup()).toContainElement(mapButton())
    expect(mapButton()).toHaveFocus()
  })

  it('초점이 있던 `지도`를 못 쓰게 되면 이동 자리에 두고, 넓어지면 방 패널로 옮긴다', () => {
    const socket = renderRoom()
    act(() => mapButton().focus())
    act(() => socket.onclose?.(new CloseEvent('close')))
    expect(exitGroup()).toHaveFocus()

    viewport.resize(DESKTOP)
    expect(document.activeElement?.id).toBe('room-panel')
  })

  it('다른 곳에 초점이 있으면 옮기지 않는다', () => {
    renderRoom()
    const command = screen.getByRole('textbox', { name: '명령' })
    act(() => command.focus())

    viewport.resize(DESKTOP)
    expect(command).toHaveFocus()

    viewport.resize(PHONE)
    expect(command).toHaveFocus()
  })

  it('넓은 화면의 패널에는 tabindex가 없어 키보드로 스크롤할 수 있다', () => {
    viewport.resize(DESKTOP)
    renderRoom()

    expect(screen.getByRole('complementary', { name: '나' })).not.toHaveAttribute('tabindex')
  })
})
