import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'

import { App } from './App'
import {
  driveToEntered,
  driveToResumed,
  emit,
  makeFakeSocket,
  sentFramesOfType,
} from './test/appHarness.testutil'
import { openExtraInputs } from './test/extraInputs.testutil'
import { isMenuOpen, menuButton, menuItem, pickMenu } from './test/gameMenu.testutil'
import { inventorySnapshotEvent, makeItemView } from './test/inventoryFixtures.testutil'
import { mapEvent } from './test/mapFixtures.testutil'
import { makeRoom, roomEvent } from './test/roomFixtures.testutil'
import { makeStats, statsEvent } from './test/statsFixtures.testutil'
import { stubViewport, type FakeViewport } from './test/viewport.testutil'

// 1080px 이하의 한 단 배치와 아래에서 여는 패널. 모양이 아니라 무엇이 있고 초점이 어디로 가는지 본다.

const PHONE = 390
const DESKTOP = 1440

let viewport: FakeViewport

beforeEach(() => {
  viewport = stubViewport(PHONE)
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function renderEntered() {
  const socket = makeFakeSocket()
  render(<App socketFactory={() => socket} />)
  driveToEntered(socket)
  return socket
}

function renderFull() {
  const socket = renderEntered()
  emit(socket, statsEvent(makeStats()))
  emit(
    socket,
    inventorySnapshotEvent('entry', [makeItemView({ id: 'd', name: '물약', useVerb: 'drink' })]),
  )
  emit(socket, roomEvent(makeRoom({ exits: ['동', '북', '휴게실'] })))
  return socket
}

const roomSheet = () => screen.getByRole('group', { name: '방' })
const roomSheetElement = () => document.getElementById('room-panel')
const selfSheet = () => screen.getByRole('complementary', { name: '나' })
const PANEL_IDS = { 방: 'room-panel', 소지품: 'self-panel' } as const
const isOpen = (name: keyof typeof PANEL_IDS) =>
  document.getElementById(PANEL_IDS[name])?.hidden === false

describe('App 좁은 화면의 배치', () => {
  it('머리글의 요약 → 로그 → 출구 → 메뉴 → 행동 → 명령 순서로 놓는다', () => {
    renderFull()

    const vitals = screen.getByRole('group', { name: '체력과 도력' })
    expect(screen.getByRole('banner')).toContainElement(vitals)
    const ordered = [
      vitals,
      screen.getByRole('group', { name: '보기' }),
      screen.getByRole('log', { name: '기록' }),
      screen.getByRole('list', { name: '출구' }),
      menuButton(),
      screen.getByRole('group', { name: '이어 쓸 말' }),
      screen.getByRole('textbox', { name: '명령' }),
    ]
    for (const [index, element] of ordered.slice(1).entries()) {
      const previous = ordered[index]
      expect(
        previous && previous.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
    }
  })

  it('닫힌 패널은 접근성 트리에서 빠지고 같은 출구 버튼은 하나뿐이다', () => {
    renderFull()

    expect(screen.queryByRole('complementary', { name: '나' })).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: '방' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '버려' })).not.toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /^북/ })).toHaveLength(1)
  })

  it('방 패널을 연 동안에도 같은 출구 버튼은 하나뿐이다', async () => {
    const user = userEvent.setup()
    renderFull()

    await user.click(menuItem('방'))

    expect(screen.getAllByRole('button', { name: /^북/ })).toHaveLength(1)
    expect(within(roomSheet()).getByRole('button', { name: /^북,/ })).toBeInTheDocument()
  })

  it('출구 줄에는 갈 수 있는 출구만 받은 순서로 있고 누르면 이동한다', async () => {
    const user = userEvent.setup()
    const socket = renderFull()

    const exits = within(screen.getByRole('list', { name: '출구' })).getAllByRole('button')
    expect(exits.map((exit) => exit.textContent)).toEqual(['동', '북', '휴게실'])

    await user.click(screen.getByRole('button', { name: '휴게실' }))
    expect(sentFramesOfType(socket.send as Mock<(data: string) => void>, 'world:move')).toEqual([
      expect.objectContaining({ direction: '휴게실' }),
    ])
  })

  it('나갈 곳이 없거나 가려진 방이면 출구 줄이 없다', () => {
    const socket = renderFull()

    emit(socket, roomEvent(makeRoom({ roomId: 2, exits: [] })))
    expect(screen.queryByRole('list', { name: '출구' })).not.toBeInTheDocument()

    emit(socket, roomEvent(makeRoom({ roomId: 3, obscured: 'dark' })))
    expect(screen.queryByRole('list', { name: '출구' })).not.toBeInTheDocument()
  })

  it('머리글에 방 이름이 없다', () => {
    renderFull()

    expect(screen.getByRole('banner')).not.toHaveTextContent('무한의 광장')
  })

  it('체력과 도력은 게임에 들어가 스탯을 받은 뒤 머리글에 하나만 있다', () => {
    const socket = makeFakeSocket()
    render(<App socketFactory={() => socket} />)
    const vitals = () => screen.queryAllByRole('group', { name: '체력과 도력' })
    expect(vitals()).toHaveLength(0)

    driveToEntered(socket)
    expect(vitals()).toHaveLength(0)
    emit(socket, statsEvent(makeStats()))

    expect(vitals()).toHaveLength(1)
    expect(screen.getByRole('banner')).toContainElement(vitals()[0] ?? null)
  })

  it('화면 전체로 연 지도의 뒤에서는 체력과 도력도 머리글과 함께 막힌다', async () => {
    const user = userEvent.setup()
    const socket = renderFull()
    const vitals = screen.getByRole('group', { name: '체력과 도력' })
    expect(vitals.closest('[inert]')).toBeNull()

    await user.click(menuItem('지도'))
    emit(socket, mapEvent())

    expect(vitals.closest('[inert]')).toBe(document.querySelector('header'))
  })

  it('연결이 끊기면 체력과 도력이 지금 값이 아님을 알린다', () => {
    const socket = renderFull()
    const vitals = screen.getByRole('group', { name: '체력과 도력' })
    expect(vitals).not.toHaveAccessibleDescription()

    act(() => socket.onclose?.(new CloseEvent('close')))

    expect(vitals).toHaveAccessibleDescription('연결이 끊겨 지금 값이 아닙니다')
  })

  it('아이콘을 1초 눌러 끊고, 다시 눌러 이으면 새 값을 받을 때 체력이 되돌아온다', () => {
    const socket = renderFull()
    // 다시 들어갈 때까지는 사라졌다가 새로 만들어지므로 볼 때마다 찾는다.
    const vitals = () => screen.getByRole('group', { name: '체력과 도력' })
    const status = screen.getByRole('status', { name: '연결 상태' })
    const plug = within(screen.getByRole('banner')).getByRole('button')
    vi.useFakeTimers()

    fireEvent.pointerDown(plug, { isPrimary: true, button: 0 })
    act(() => {
      vi.advanceTimersByTime(1000)
    })
    expect(socket.close).toHaveBeenCalledTimes(1)
    expect(status).toHaveAttribute('data-status', 'disconnected')
    fireEvent.pointerUp(plug, { isPrimary: true, button: 0 })
    fireEvent.click(plug, { detail: 1 })
    expect(status).toHaveAttribute('data-status', 'disconnected')

    fireEvent.click(plug)
    driveToResumed(socket)
    expect(status).toHaveAttribute('data-status', 'ready')
    expect(vitals()).toHaveAccessibleDescription('연결이 끊겨 지금 값이 아닙니다')

    emit(socket, statsEvent(makeStats()))
    expect(vitals()).not.toHaveAccessibleDescription()
  })

  it('넓은 화면에는 요약, 출구 줄, 메뉴가 없다', () => {
    viewport.resize(DESKTOP)
    renderFull()

    expect(screen.queryByRole('group', { name: '체력과 도력' })).not.toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /^북/ })).toHaveLength(1)
    expect(screen.queryByRole('button', { name: '방' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '메뉴' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '닫기' })).not.toBeInTheDocument()
    expect(selfSheet()).toBeInTheDocument()
    expect(screen.getByRole('banner')).toHaveTextContent('무한의 광장')
  })
})

describe('App 출구 줄의 `메뉴`와 방 패널의 `지도`', () => {
  const mapButtons = () => screen.queryAllByRole('button', { name: '지도' })
  const menus = () => screen.queryAllByRole('button', { name: '메뉴' })

  it.each([
    ['출구가 있는 방', makeRoom({ exits: ['동'] })],
    ['출구가 없는 방', makeRoom({ exits: [] })],
    ['어두운 방', makeRoom({ exits: [], obscured: 'dark' })],
    ['눈이 먼 상태', makeRoom({ exits: [], obscured: 'blind' })],
  ])('%s에 메뉴가 하나 있고 지도를 누를 수 있다', (_name, room) => {
    const socket = renderEntered()
    emit(socket, roomEvent(room))

    expect(menus()).toHaveLength(1)
    expect(menus()[0]).toBeEnabled()
    expect(screen.getByRole('group', { name: '이동' })).toContainElement(menus()[0] ?? null)
    expect(mapButtons()).toHaveLength(0)
    expect(menuItem('지도')).toBeEnabled()
    expect(mapButtons()).toHaveLength(1)
  })

  it('방 정보가 오기 전에도 있고, 스크롤하는 출구 목록의 밖에 있다', () => {
    const socket = renderEntered()
    expect(menus()).toHaveLength(1)
    expect(menuItem('지도')).toBeEnabled()

    emit(socket, roomEvent(makeRoom({ exits: ['동'] })))
    expect(screen.getByRole('list', { name: '출구' })).not.toContainElement(menuButton())
  })

  it('연결이 끊긴 동안에는 메뉴를 열 수 있지만 지도는 누를 수 없다', () => {
    const socket = renderFull()
    act(() => socket.onclose?.(new CloseEvent('close')))
    expect(menus()[0]).toBeEnabled()
    expect(menuItem('지도')).toBeDisabled()
  })

  it('나 패널을 열면 메뉴만 보이고, 방 패널을 열면 패널의 `지도`만 보인다', () => {
    renderFull()

    pickMenu('소지품')
    expect(menus()).toHaveLength(1)
    expect(mapButtons()).toHaveLength(0)
    expect(roomSheetElement()).not.toBeVisible()

    pickMenu('방')
    expect(menus()).toHaveLength(0)
    expect(mapButtons()).toHaveLength(1)
    expect(roomSheet()).toContainElement(mapButtons()[0] ?? null)
  })

  it('넓은 화면에는 방 패널의 버튼 하나뿐이다', () => {
    viewport.resize(DESKTOP)
    renderFull()
    expect(mapButtons()).toHaveLength(1)
    expect(menus()).toHaveLength(0)
  })

  it('메뉴에서 연 지도를 Esc로 닫으면 초점이 메뉴에 있다', async () => {
    const user = userEvent.setup()
    const socket = renderFull()
    await user.click(menuItem('지도'))
    emit(socket, mapEvent())
    expect(menuButton()).not.toHaveFocus()

    await user.keyboard('{Escape}')

    expect(isOpen('방')).toBe(false)
    expect(isMenuOpen()).toBe(false)
    expect(menuButton()).toHaveFocus()
  })

  it('방 패널에서 연 지도를 Esc로 닫으면 초점이 그 버튼에 있다', async () => {
    const user = userEvent.setup()
    const socket = renderFull()
    await user.click(menuItem('방'))
    const button = within(roomSheet()).getByRole('button', { name: '지도' })
    await user.click(button)
    emit(socket, mapEvent())
    expect(button).not.toHaveFocus()

    await user.keyboard('{Escape}')

    expect(isOpen('방')).toBe(true)
    expect(button).toHaveFocus()
  })
})

describe('App 아래에서 여는 패널', () => {
  it.each([
    ['방', roomSheet],
    ['소지품', selfSheet],
  ] as const)('메뉴의 %s은 자기 패널을 열고 초점을 옮긴다', async (name, sheet) => {
    const user = userEvent.setup()
    renderFull()
    expect(isOpen(name)).toBe(false)

    await user.click(menuItem(name))

    expect(isOpen(name)).toBe(true)
    expect(sheet()).toHaveFocus()
    expect(isMenuOpen()).toBe(false)
  })

  it('닫기 버튼으로 닫으면 초점이 메뉴로 돌아간다', async () => {
    const user = userEvent.setup()
    renderFull()
    await user.click(menuItem('방'))

    await user.click(within(roomSheet()).getByRole('button', { name: '닫기' }))

    expect(isOpen('방')).toBe(false)
    expect(menuButton()).toHaveFocus()
  })

  it('Esc로 닫으면 초점이 메뉴로 돌아간다', async () => {
    const user = userEvent.setup()
    renderFull()
    await user.click(menuItem('소지품'))
    await user.tab()

    await user.keyboard('{Escape}')

    expect(isOpen('소지품')).toBe(false)
    expect(menuButton()).toHaveFocus()
  })

  it('초점이 로그에 있어도 Esc로 닫힌다', async () => {
    const user = userEvent.setup()
    renderFull()
    await user.click(menuItem('방'))
    act(() => screen.getByRole('log', { name: '기록' }).focus())
    expect(isOpen('방')).toBe(true)

    await user.keyboard('{Escape}')

    expect(isOpen('방')).toBe(false)
    expect(menuButton()).toHaveFocus()
  })

  it('한 번에 하나만 열리고, 바꿔 열면 초점도 새 패널을 따른다', () => {
    renderFull()
    pickMenu('소지품')
    pickMenu('방')

    expect(isOpen('소지품')).toBe(false)
    expect(isOpen('방')).toBe(true)
    expect(screen.queryByRole('complementary', { name: '나' })).not.toBeInTheDocument()
    expect(roomSheet()).toHaveFocus()

    fireEvent.keyDown(roomSheet(), { key: 'Escape' })
    expect(menuButton()).toHaveFocus()
  })

  it('패널에 가려진 입력 영역으로 초점이 가면 패널이 닫히고 초점은 그대로다', () => {
    renderFull()
    pickMenu('소지품')
    const command = screen.getByRole('textbox', { name: '명령' })

    act(() => command.focus())

    expect(isOpen('소지품')).toBe(false)
    expect(command).toHaveFocus()
  })

  it('방 정보가 오기 전에 열어도 닫을 수 있다', async () => {
    const user = userEvent.setup()
    renderEntered()

    await user.click(menuItem('방'))

    expect(roomSheet()).toHaveTextContent('방 정보를 기다리는 중…')
    expect(within(roomSheet()).getByRole('button', { name: '닫기' })).toBeEnabled()
  })
})

describe('App 패널 안의 초점', () => {
  it('누른 출구가 이동으로 사라지면 출구 목록으로, 출구도 없으면 패널로 초점을 옮긴다', async () => {
    const user = userEvent.setup()
    const socket = renderFull()
    await user.click(menuItem('방'))
    await user.click(within(roomSheet()).getByRole('button', { name: /^북,/ }))

    emit(socket, roomEvent(makeRoom({ roomId: 2, name: '좁은 골목', exits: ['남'] })))

    expect(isOpen('방')).toBe(true)
    expect(within(roomSheet()).getByRole('list', { name: '출구' })).toHaveFocus()

    emit(socket, roomEvent(makeRoom({ roomId: 3, exits: [] })))
    expect(roomSheet()).toHaveFocus()
  })

  it('연결이 끊겨 초점이 있던 버튼을 못 쓰게 되면 패널로 옮기고 Esc로 닫힌다', async () => {
    const user = userEvent.setup()
    const socket = renderFull()
    await user.click(menuItem('소지품'))
    act(() => within(selfSheet()).getByRole('button', { name: '마셔' }).focus())

    act(() => socket.onclose?.(new CloseEvent('close')))

    expect(selfSheet()).toHaveFocus()
    await user.keyboard('{Escape}')
    expect(menuButton()).toHaveFocus()
  })

  it('초점이 있던 버튼이 남아 있으면 옮기지 않는다', async () => {
    const user = userEvent.setup()
    const socket = renderFull()
    await user.click(menuItem('방'))
    const close = within(roomSheet()).getByRole('button', { name: '닫기' })
    act(() => close.focus())

    emit(socket, roomEvent(makeRoom({ roomId: 2, exits: ['남'] })))

    expect(close).toHaveFocus()
  })

  it('패널 밖에 초점이 있으면 패널이 바뀌어도 가져오지 않는다', async () => {
    const user = userEvent.setup()
    const socket = renderFull()
    await user.click(menuItem('방'))
    act(() => within(roomSheet()).getByRole('button', { name: /^북,/ }).focus())
    const log = screen.getByRole('log', { name: '기록' })
    act(() => log.focus())

    emit(socket, roomEvent(makeRoom({ roomId: 2, exits: ['남'] })))

    expect(log).toHaveFocus()
  })
})

describe('App 화면 폭이 바뀔 때', () => {
  it('연 채로 넓어지면 보통 패널이 되고, 다시 좁아지면 닫혀 있다', async () => {
    const user = userEvent.setup()
    renderFull()
    await user.click(menuItem('소지품'))
    act(() => within(selfSheet()).getByRole('button', { name: '닫기' }).focus())

    viewport.resize(DESKTOP)

    expect(screen.queryByRole('button', { name: '닫기' })).not.toBeInTheDocument()
    expect(selfSheet()).toHaveFocus()
    expect(screen.getByRole('region', { name: '방' })).toBeInTheDocument()

    viewport.resize(PHONE)

    expect(isOpen('소지품')).toBe(false)
    expect(screen.queryByRole('complementary', { name: '나' })).not.toBeInTheDocument()
  })

  it('오가도 쓰던 글, 고른 탭, 로그가 그대로고, 펼친 추가 입력은 접힌다', async () => {
    const user = userEvent.setup()
    viewport.resize(DESKTOP)
    renderFull()
    openExtraInputs()
    await user.type(screen.getByRole('textbox', { name: '명령' }), '북쪽에 누가')
    await user.click(screen.getByRole('button', { name: '대화' }))
    const log = screen.getByRole('log', { name: '기록' })
    expect(screen.getByRole('group', { name: '채널 표시' })).toBeVisible()

    for (const width of [PHONE, DESKTOP]) {
      viewport.resize(width)

      expect(screen.getByRole('textbox', { name: '명령' })).toHaveValue('북쪽에 누가')
      expect(screen.getByText('채널 표시')).not.toBeVisible()
      expect(screen.getByRole('button', { name: '대화' })).toHaveAttribute('aria-pressed', 'true')
      expect(screen.getByRole('log', { name: '기록' })).toBe(log)
    }
  })
})
