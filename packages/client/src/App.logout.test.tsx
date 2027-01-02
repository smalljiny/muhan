import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { App } from './App'
import { driveToEntered, driveToSelecting, emit, makeFakeSocket } from './test/appHarness.testutil'
import { openCreate } from './test/characterCreate.testutil'
import { menuButton } from './test/gameMenu.testutil'
import { disconnect } from './test/optionsTable.testutil'
import { openSettings } from './test/settingsPanel.testutil'
import { stubViewport, type FakeViewport } from './test/viewport.testutil'
import type { SocketLike } from './transport/wsClient'

// `로그아웃` 버튼의 자리와 실패 알림(google-login 스펙 §3.4).

const PHONE = 390
const DESKTOP = 1440
const WIDTHS = [
  ['넓은 화면', DESKTOP],
  ['좁은 화면', PHONE],
] as const
const FAILED = '로그아웃하지 못했습니다. 다시 시도해 주세요.'
const STICKY = { type: 'error', code: 'forbidden', message: '운영자만 할 수 있습니다.' }

let viewport: FakeViewport

beforeEach(() => {
  viewport = stubViewport(DESKTOP)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const logoutButtons = () => screen.queryAllByRole('button', { name: '로그아웃' })
const logoutButton = () => screen.getByRole('button', { name: '로그아웃' })
const inHeader = () =>
  within(screen.getByRole('banner')).queryByRole('button', { name: '로그아웃' })
/** 좁은 화면의 `로그아웃`. 패널이 닫혀 있으면 먼저 연다. */
const sheetLogoutButton = () => {
  openSettings()
  return within(screen.getByRole('group', { name: '설정' })).getByRole('button', {
    name: '로그아웃',
  })
}
const failure = () => screen.queryByText(FAILED)

/** 부를 때마다 답을 기다리는 로그아웃. settle이 마지막 요청에 답한다. */
function pendingLogout() {
  const settles: ((ok: boolean) => void)[] = []
  const onLogout = vi.fn(() => new Promise<boolean>((resolve) => settles.push(resolve)))
  const settle = (ok: boolean) =>
    act(async () => {
      settles.at(-1)?.(ok)
      await Promise.resolve()
    })
  return { onLogout, settle }
}

function renderApp(drive: (socket: SocketLike) => void = driveToEntered) {
  const user = userEvent.setup()
  const socket = makeFakeSocket()
  const { onLogout, settle } = pendingLogout()
  render(<App socketFactory={() => socket} onLogout={onLogout} />)
  drive(socket)
  return { user, socket, onLogout, settle }
}

describe('App 로그아웃 버튼의 자리', () => {
  it.each(WIDTHS)('%s: 연결 중, 캐릭터 선택, 캐릭터 만들기에서는 머리글에 있다', (_name, width) => {
    viewport.resize(width)
    const { socket } = renderApp(() => {})
    expect(inHeader()).toBeInTheDocument()

    driveToSelecting(socket)
    expect(screen.getByRole('button', { name: /^용사 Lv/ })).toBeInTheDocument()
    expect(inHeader()).toBeInTheDocument()
    expect(logoutButtons()).toHaveLength(1)

    openCreate()
    expect(screen.getByRole('heading', { name: '새 캐릭터' })).toBeInTheDocument()
    expect(inHeader()).toBeInTheDocument()
    expect(logoutButtons()).toHaveLength(1)
  })

  it('넓은 게임 화면에서는 머리글의 끝에 하나만 있다', () => {
    renderApp()

    const names = within(screen.getByRole('banner')).getAllByRole('button')
    expect(names.map((button) => button.textContent)).toEqual(['설정', '로그아웃'])
    expect(logoutButtons()).toHaveLength(1)
  })

  it('좁은 게임 화면에서는 설정 패널에 하나만 있다', () => {
    viewport.resize(PHONE)
    renderApp()
    expect(logoutButtons()).toEqual([])

    const button = sheetLogoutButton()
    expect(inHeader()).toBeNull()
    expect(logoutButtons()).toEqual([button])
  })

  it('폭이 바뀌면 새 자리로 옮기고 초점은 메뉴로, 패널에서 넓어지면 머리글의 설정으로 간다', () => {
    renderApp()
    act(() => logoutButton().focus())
    const options = () => screen.getByRole('button', { name: '설정' })

    viewport.resize(PHONE)
    expect(inHeader()).toBeNull()
    expect(menuButton()).toHaveFocus()

    const button = sheetLogoutButton()
    act(() => button.focus())
    viewport.resize(DESKTOP)
    expect(inHeader()).toBeInTheDocument()
    expect(options()).toHaveFocus()
    expect(screen.getByRole('banner')).toContainElement(options())
  })

  it('로그아웃을 주지 않으면 어느 화면에도 없다', () => {
    const socket = makeFakeSocket()
    render(<App socketFactory={() => socket} />)
    expect(logoutButtons()).toEqual([])
    driveToEntered(socket)
    expect(logoutButtons()).toEqual([])
    viewport.resize(PHONE)
    expect(logoutButtons()).toEqual([])
  })

  it('좁은 화면에서 글을 쓰는 동안에는 메뉴와 패널이 함께 막힌다', () => {
    viewport.resize(PHONE)
    const { socket } = renderApp()

    emit(socket, { type: 'board:composing' })

    expect(screen.getByText('로그아웃').closest('[inert]')).toBe(
      document.getElementById('settings-panel'),
    )
    expect(menuButton().closest('[inert]')).toBe(screen.getByRole('group', { name: '이동' }))
  })
})

describe.each([
  ['넓은 화면', DESKTOP, logoutButton, '설정'],
  ['좁은 화면', PHONE, sheetLogoutButton, '캐릭터 설정'],
] as const)('App 로그아웃 누르기: %s', (_name, width, logoutButton, optionsName) => {
  beforeEach(() => {
    viewport.resize(width)
  })

  it('연결이 끊겨 있어도 눌린다', async () => {
    const { user, socket, onLogout } = renderApp()
    disconnect(socket)
    const button = logoutButton()
    expect(screen.getByRole('button', { name: optionsName })).toBeDisabled()

    await user.click(button)

    expect(onLogout).toHaveBeenCalledTimes(1)
  })

  it('요청하는 동안 다시 눌러도 한 번만 요청하고, 실패한 뒤에는 다시 요청한다', async () => {
    const { onLogout, settle } = renderApp()

    fireEvent.click(logoutButton())
    fireEvent.click(logoutButton())
    expect(onLogout).toHaveBeenCalledTimes(1)

    await settle(false)
    fireEvent.click(logoutButton())
    expect(onLogout).toHaveBeenCalledTimes(2)
  })
})

describe('App 로그아웃 실패', () => {
  it('게임은 그대로이고 문구를 알린다', async () => {
    const { socket, settle } = renderApp()
    fireEvent.click(logoutButton())
    expect(failure()).toBeNull()

    await settle(false)

    expect(screen.getByRole('alert')).toHaveTextContent(FAILED)
    expect(screen.getByRole('log', { name: '기록' })).toBeInTheDocument()
    expect(socket.close).not.toHaveBeenCalled()
  })

  it('닫지 않은 오류 배너가 있어도 함께 보이고, 저마다 닫힌다', async () => {
    const { user, socket, settle } = renderApp()
    emit(socket, STICKY)
    fireEvent.click(logoutButton())
    await settle(false)

    const alerts = screen.getAllByRole('alert')
    expect(alerts).toHaveLength(2)
    expect(alerts[0]).toHaveTextContent(FAILED)
    expect(alerts[1]).toHaveTextContent(STICKY.message)

    await user.click(within(alerts[0]!).getByRole('button', { name: '닫기' }))
    expect(failure()).toBeNull()
    expect(screen.getByRole('alert')).toHaveTextContent(STICKY.message)
  })

  it('다시 누르면 앞의 문구를 지운다', async () => {
    const { settle } = renderApp()
    fireEvent.click(logoutButton())
    await settle(false)
    expect(failure()).toBeInTheDocument()

    fireEvent.click(logoutButton())

    expect(failure()).toBeNull()
  })
})
