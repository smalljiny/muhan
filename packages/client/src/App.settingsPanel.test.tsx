import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { App } from './App'
import { driveToEntered, emit, makeFakeSocket } from './test/appHarness.testutil'
import { openExtraInputs } from './test/extraInputs.testutil'
import { isMenuOpen, menuButton, pickMenu } from './test/gameMenu.testutil'
import { commandTexts, disconnect, input, SHOP } from './test/optionsTable.testutil'
import { makeRoom, roomEvent } from './test/roomFixtures.testutil'
import { openSettings } from './test/settingsPanel.testutil'
import { stubViewport, type FakeViewport } from './test/viewport.testutil'
import type { SocketLike } from './transport/wsClient'

// 좁은 화면의 `설정` 패널(mobile-menu 스펙 §3.4)과 폭이 바뀔 때의 초점(§3.5). `캐릭터 설정`이 보내는 것과 로그의 바닥은
// App.optionsButton.test.tsx도 본다.

const PHONE = 390
const DESKTOP = 1440
const FAILED = '로그아웃하지 못했습니다. 다시 시도해 주세요.'
const MAIL = { type: 'mail:composing', recipient: '철수' }
const DIALOG = { type: 'family:composing', step: 'leave' }

let viewport: FakeViewport

beforeEach(() => {
  viewport = stubViewport(PHONE)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

interface RenderOptions {
  width?: number
  onLogout?: (() => Promise<boolean>) | undefined
}

function renderEntered(options: RenderOptions = {}) {
  const { width = PHONE, onLogout } = { onLogout: () => Promise.resolve(false), ...options }
  viewport.resize(width)
  const send = vi.fn<(data: string) => void>()
  const socket: SocketLike = { ...makeFakeSocket(), send }
  render(<App socketFactory={() => socket} onLogout={onLogout} />)
  driveToEntered(socket)
  emit(socket, roomEvent(makeRoom({ exits: ['동', '북'] })))
  send.mockClear()
  const frames = () => send.mock.calls.map(([data]) => JSON.parse(data) as unknown)
  return { user: userEvent.setup(), socket, frames }
}

const button = (name: string) => screen.getByRole('button', { name })
const header = () => within(screen.getByRole('banner'))
const sheet = () => screen.getByRole('group', { name: '설정' })
const isShown = () => screen.queryByRole('group', { name: '설정' }) !== null
const inSheet = (name: string) => within(sheet()).getByRole('button', { name })
const tellSound = () => screen.getByRole('checkbox', { name: '이야기가 오면 소리 내기' })
const channel = () =>
  within(screen.getByRole('group', { name: '채널 표시' })).getAllByRole('checkbox')[0]!
const larger = () => screen.getByRole('radio', { name: '더 크게' })

describe('App 설정 패널의 자리', () => {
  it('닫힌 채로 시작하고, 열면 초점을 받는다', () => {
    renderEntered()
    expect(isShown()).toBe(false)

    openSettings()

    expect(isMenuOpen()).toBe(false)
    expect(sheet().id).toBe('settings-panel')
    expect(sheet()).toHaveFocus()
  })

  it('캐릭터 설정, 채널 표시, 글자 크기, 이야기 소리, 로그아웃 차례로 놓는다', () => {
    renderEntered()
    openSettings()

    const ordered = [
      inSheet('닫기'),
      inSheet('캐릭터 설정'),
      within(sheet()).getByRole('group', { name: '채널 표시' }),
      within(sheet()).getByRole('group', { name: '글자 크기' }),
      within(sheet()).getByRole('checkbox', { name: '이야기가 오면 소리 내기' }),
      inSheet('로그아웃'),
    ]
    for (const [index, element] of ordered.slice(1).entries()) {
      const previous = ordered[index]
      expect(
        previous && previous.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
    }
    expect(within(sheet()).getAllByRole('button').at(-1)).toBe(inSheet('로그아웃'))
  })

  it('좁은 화면에는 추가 입력이 없고, 로그아웃은 패널에만 있다', () => {
    renderEntered()
    expect(screen.queryByText('추가 입력')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '로그아웃' })).not.toBeInTheDocument()

    openSettings()
    expect(screen.getAllByRole('button', { name: '로그아웃' })).toEqual([inSheet('로그아웃')])
  })

  it('넓은 화면에는 설정 패널이 없다', () => {
    renderEntered({ width: DESKTOP })

    expect(document.getElementById('settings-panel')).toBeNull()
    expect(screen.queryByText('캐릭터 설정')).not.toBeInTheDocument()
    expect(screen.getByText('추가 입력')).toBeInTheDocument()
  })
})

describe('App 설정 패널의 캐릭터 설정', () => {
  it('패널을 닫고 `설정`을 친 것처럼 보내며 전체 탭을 보인다', async () => {
    const { user, frames } = renderEntered()
    await user.type(input(), '쓰던 글')
    await user.click(button('전투'))
    openSettings()

    await user.click(inSheet('캐릭터 설정'))

    expect(isShown()).toBe(false)
    expect(menuButton()).toHaveFocus()
    expect(frames()).toEqual([{ type: 'character:setOption' }])
    expect(commandTexts()).toEqual(['설정'])
    expect(button('전체')).toHaveAttribute('aria-pressed', 'true')
    expect(input()).toHaveValue('쓰던 글')
  })

  it('이어서 누른 클릭은 보내지도 닫지도 않는다', () => {
    const { frames } = renderEntered()
    openSettings()

    fireEvent.click(inSheet('캐릭터 설정'), { detail: 2 })

    expect(isShown()).toBe(true)
    expect(frames()).toEqual([])
  })

  it('캐릭터 설정을 이어 누른 둘째 클릭은 드러난 로그의 버튼을 누르지 않는다', () => {
    const { socket } = renderEntered()
    emit(socket, SHOP)
    openSettings()
    fireEvent.click(inSheet('캐릭터 설정'), { detail: 1 })
    const product = button('단검 30냥')

    // 막지 않으면 누르는 순간 초점도 그리로 간다.
    expect(fireEvent.mouseDown(product, { detail: 2 })).toBe(false)
    fireEvent.click(product, { detail: 2 })

    expect(product).toHaveAttribute('aria-pressed', 'false')
    expect(input()).toHaveValue('')
    expect(menuButton()).toHaveFocus()
  })

  it('한 줄 대화 중에는 못 쓴다', () => {
    const { socket, frames } = renderEntered()
    emit(socket, DIALOG)
    openSettings()

    expect(inSheet('캐릭터 설정')).toBeDisabled()
    fireEvent.click(inSheet('캐릭터 설정'))
    expect(isShown()).toBe(true)
    expect(frames()).toEqual([])
  })

  it('초점이 있는 채로 끊겨 못 쓰게 되면 초점은 패널에 남는다', () => {
    const { socket } = renderEntered()
    openSettings()
    act(() => inSheet('캐릭터 설정').focus())

    disconnect(socket)

    expect(inSheet('캐릭터 설정')).toBeDisabled()
    expect(sheet()).toHaveFocus()
  })
})

describe('App 설정 패널의 표시 설정', () => {
  it('미연결이어도 채널, 글자 크기, 이야기 소리를 바꿀 수 있다', async () => {
    const { user, socket } = renderEntered()
    disconnect(socket)
    openSettings()

    await user.click(channel())
    await user.click(larger())
    await user.click(tellSound())

    expect(channel()).not.toBeChecked()
    expect(larger()).toBeChecked()
    expect(document.documentElement).toHaveAttribute('data-text-size', 'larger')
    expect(tellSound()).toBeChecked()
    expect(isShown()).toBe(true)
  })

  it('넓은 화면에서 펼친 추가 입력은 좁아졌다 넓어지면 접힌 채이고, 고른 값은 남는다', async () => {
    const { user } = renderEntered({ width: DESKTOP })
    openExtraInputs()
    await user.click(channel())
    await user.click(tellSound())

    viewport.resize(PHONE)
    expect(screen.queryByText('추가 입력')).not.toBeInTheDocument()
    openSettings()
    expect(channel()).not.toBeChecked()
    expect(tellSound()).toBeChecked()
    await user.click(larger())

    viewport.resize(DESKTOP)
    expect(screen.getByText('추가 입력').closest('details')?.open).toBe(false)
    openExtraInputs()
    expect(channel()).not.toBeChecked()
    expect(tellSound()).toBeChecked()
    expect(larger()).toBeChecked()
  })
})

describe('App 설정 패널의 로그아웃', () => {
  it('미연결이어도 눌리고, 패널을 닫고, 실패하면 배너로 알린다', async () => {
    const onLogout = vi.fn(() => Promise.resolve(false))
    const { user, socket } = renderEntered({ onLogout })
    disconnect(socket)
    openSettings()

    await user.click(inSheet('로그아웃'))

    expect(onLogout).toHaveBeenCalledTimes(1)
    expect(isShown()).toBe(false)
    expect(await screen.findByText(FAILED)).toBeInTheDocument()
    expect(menuButton()).toHaveFocus()
  })

  it('로그아웃을 받지 않으면 그리지 않는다', () => {
    renderEntered({ onLogout: undefined })
    openSettings()

    const names = within(sheet()).getAllByRole('button')
    expect(names.map((it) => it.textContent)).toEqual(['닫기', '캐릭터 설정'])
  })
})

describe('App 설정 패널의 여닫기', () => {
  it.each([
    ['닫기', () => fireEvent.click(inSheet('닫기'))],
    ['Esc', () => fireEvent.keyDown(sheet(), { key: 'Escape' })],
  ])('%s로 닫으면 초점이 메뉴로 돌아간다', (_name, close) => {
    renderEntered()
    openSettings()

    close()

    expect(isShown()).toBe(false)
    expect(menuButton()).toHaveFocus()
  })

  it('한 번에 하나만 열린다', () => {
    renderEntered()
    pickMenu('소지품')
    openSettings()
    expect(isShown()).toBe(true)
    expect(document.getElementById('self-panel')).not.toBeVisible()

    pickMenu('방')
    expect(isShown()).toBe(false)
    expect(document.getElementById('room-panel')).toBeVisible()
  })

  it('글쓰기 칸이 열리면 닫히고, 칸을 닫아도 다시 열리지 않는다', () => {
    const { socket } = renderEntered()
    openSettings()

    emit(socket, MAIL)
    expect(isShown()).toBe(false)
    expect(screen.getByRole('textbox', { name: '내용' })).toHaveFocus()

    fireEvent.click(button('그만두기'))
    expect(isShown()).toBe(false)
  })

  it('연 채로 넓어졌다 다시 좁아지면 닫혀 있다', () => {
    renderEntered()
    openSettings()

    viewport.resize(DESKTOP)
    viewport.resize(PHONE)

    expect(isShown()).toBe(false)
  })
})

describe('App 넓어질 때 설정 패널의 초점', () => {
  const places: readonly [string, () => void][] = [
    ['패널', openSettings],
    [
      '패널의 라디오',
      () => {
        openSettings()
        act(() => larger().focus())
      },
    ],
  ]

  it.each(places)('%s에 있었으면 머리글의 설정으로 간다', (_name, place) => {
    renderEntered()
    place()

    viewport.resize(DESKTOP)

    expect(header().getByRole('button', { name: '설정' })).toHaveFocus()
  })

  it.each(places)('미연결이고 %s에 있었으면 머리글의 로그아웃으로 간다', (_name, place) => {
    const { socket } = renderEntered()
    disconnect(socket)
    place()

    viewport.resize(DESKTOP)

    expect(header().getByRole('button', { name: '로그아웃' })).toHaveFocus()
  })

  it.each(places)('미연결이고 로그아웃도 없으면 %s에서 나 패널로 간다', (_name, place) => {
    const { socket } = renderEntered({ onLogout: undefined })
    disconnect(socket)
    place()

    viewport.resize(DESKTOP)

    expect(screen.getByRole('complementary', { name: '나' })).toHaveFocus()
  })
})

describe('App 좁아질 때 설정과 추가 입력의 초점', () => {
  it.each([
    ['설정', () => header().getByRole('button', { name: '설정' })],
    ['로그아웃', () => header().getByRole('button', { name: '로그아웃' })],
    ['추가 입력', () => screen.getByText('추가 입력')],
    [
      '펼친 추가 입력의 체크박스',
      () => {
        openExtraInputs()
        return tellSound()
      },
    ],
  ])('%s에 있었으면 메뉴로, 다시 넓어지면 방 패널의 `지도`로 간다', (_name, place) => {
    renderEntered({ width: DESKTOP })
    const element = place()
    act(() => element.focus())
    expect(element).toHaveFocus()

    viewport.resize(PHONE)
    expect(menuButton()).toHaveFocus()

    viewport.resize(DESKTOP)
    expect(button('지도')).toHaveFocus()
  })

  it('다른 곳으로 옮긴 뒤면 가져오지 않는다', () => {
    renderEntered({ width: DESKTOP })
    act(() => header().getByRole('button', { name: '로그아웃' }).focus())
    act(() => input().focus())

    for (const width of [PHONE, DESKTOP]) {
      viewport.resize(width)
      expect(input()).toHaveFocus()
    }
  })

  it('빈 곳을 눌러 초점을 놓은 뒤면 가져오지 않는다', () => {
    renderEntered({ width: DESKTOP })
    const logout = header().getByRole('button', { name: '로그아웃' })
    act(() => logout.focus())
    act(() => logout.blur())

    viewport.resize(PHONE)
    expect(document.body).toHaveFocus()
  })

  it('창이 초점을 잃은 사이에 좁아져도 옮긴다', () => {
    renderEntered({ width: DESKTOP })
    const logout = header().getByRole('button', { name: '로그아웃' })
    act(() => logout.focus())
    // 창이 초점을 잃으면 blur가 오지만 요소는 여전히 activeElement다.
    fireEvent.blur(logout)

    viewport.resize(PHONE)

    expect(menuButton()).toHaveFocus()
  })
})
