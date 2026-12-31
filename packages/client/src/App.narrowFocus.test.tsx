import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { App } from './App'
import { driveToEntered, emit, makeFakeSocket } from './test/appHarness.testutil'
import { menuButton, menuItem } from './test/gameMenu.testutil'
import { inventorySnapshotEvent, makeItemView } from './test/inventoryFixtures.testutil'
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
  it.each<[string, () => HTMLElement]>([
    [
      '방 패널의 출구',
      () =>
        within(screen.getByRole('region', { name: '방' })).getByRole('button', { name: /^북,/ }),
    ],
    [
      '나 패널의 버튼',
      () =>
        within(screen.getByRole('complementary', { name: '나' })).getByRole('button', {
          name: '마셔',
        }),
    ],
  ])('%s에 초점을 둔 채 좁아지면 메뉴로 옮긴다', (_name, place) => {
    viewport.resize(DESKTOP)
    const socket = renderRoom()
    emit(
      socket,
      inventorySnapshotEvent('entry', [makeItemView({ name: '물약', useVerb: 'drink' })]),
    )
    act(() => place().focus())

    viewport.resize(PHONE)

    expect(menuButton()).toHaveFocus()
  })

  const focusPlaces: readonly [string, () => HTMLElement][] = [
    ['메뉴', menuButton],
    ['묶음의 지도', () => menuItem('지도')],
    ['묶음의 소지품', () => menuItem('소지품')],
    ['묶음의 설정', () => menuItem('설정')],
  ]

  it.each(focusPlaces)('%s에 초점을 둔 채 넓어지면 방 패널의 `지도`로 옮긴다', (_name, place) => {
    renderRoom()
    const element = place()
    act(() => element.focus())

    viewport.resize(DESKTOP)

    expect(document.getElementById('room-panel')).toContainElement(mapButton())
    expect(mapButton()).toHaveFocus()
  })

  it.each([focusPlaces[0]!, focusPlaces[2]!])(
    '미연결이고 %s에 초점을 둔 채 넓어지면 방 패널로 옮긴다',
    (_name, place) => {
      const socket = renderRoom()
      act(() => socket.onclose?.(new CloseEvent('close')))
      const element = place()
      act(() => element.focus())

      viewport.resize(DESKTOP)

      expect(document.activeElement?.id).toBe('room-panel')
    },
  )

  it('출구 줄에 초점을 둔 채 넓어지면 방 패널로 옮긴다', () => {
    renderRoom()
    act(() => screen.getByRole('button', { name: '동' }).focus())

    viewport.resize(DESKTOP)

    expect(document.activeElement?.id).toBe('room-panel')
  })

  const mapButton = () => screen.getByRole('button', { name: '지도' })

  it('메뉴에 초점을 둔 채 넓어지면 방 패널의 `지도`로, 다시 좁아지면 메뉴로 옮긴다', () => {
    renderRoom()
    act(() => menuButton().focus())

    viewport.resize(DESKTOP)
    expect(document.getElementById('room-panel')).toContainElement(mapButton())
    expect(mapButton()).toHaveFocus()

    viewport.resize(PHONE)
    expect(exitGroup()).toContainElement(menuButton())
    expect(menuButton()).toHaveFocus()
  })

  it('방 패널의 `지도`에 초점을 둔 채 넓어지면 그대로고, 거기서 좁아지면 메뉴로 옮긴다', async () => {
    const user = userEvent.setup()
    renderRoom()
    await user.click(menuItem('방'))
    act(() => mapButton().focus())

    viewport.resize(DESKTOP)
    expect(mapButton()).toHaveFocus()

    viewport.resize(PHONE)
    expect(exitGroup()).toContainElement(menuButton())
    expect(menuButton()).toHaveFocus()
  })

  it('초점이 있던 묶음의 `지도`를 못 쓰게 되면 메뉴에 두고, 넓어지면 방 패널로 옮긴다', () => {
    const socket = renderRoom()
    const map = menuItem('지도')
    act(() => map.focus())
    act(() => socket.onclose?.(new CloseEvent('close')))
    expect(menuButton()).toHaveFocus()

    viewport.resize(DESKTOP)
    expect(document.activeElement?.id).toBe('room-panel')
  })

  it('넓은 화면에서 옮겨 온 메뉴의 초점도, 연결이 끊긴 뒤 넓어지면 방 패널로 옮긴다', () => {
    viewport.resize(DESKTOP)
    const socket = renderRoom()
    act(() => mapButton().focus())
    viewport.resize(PHONE)
    act(() => socket.onclose?.(new CloseEvent('close')))
    expect(menuButton()).toHaveFocus()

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
