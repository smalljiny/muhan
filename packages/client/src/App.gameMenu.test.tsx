import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent, { type UserEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { App } from './App'
import { driveToEntered, driveToSelecting, emit, makeFakeSocket } from './test/appHarness.testutil'
import {
  isMenuOpen,
  menuButton,
  menuGroup,
  menuItem,
  openMenu,
  pickMenu,
  queryMenuButton,
  type MenuItemName,
} from './test/gameMenu.testutil'
import { mapEvent } from './test/mapFixtures.testutil'
import { commandTexts, disconnect, input } from './test/optionsTable.testutil'
import { makeRoom, roomEvent } from './test/roomFixtures.testutil'
import { openSettings } from './test/settingsPanel.testutil'
import { BOLT, spellsEvent } from './test/spellFixtures.testutil'
import { stubViewport, type FakeViewport } from './test/viewport.testutil'
import type { SocketLike } from './transport/wsClient'

// 좁은 화면의 `메뉴`(mobile-menu 스펙 §3.2)와 패널을 닫은 뒤의 초점(§3.5). 묶음의 자리, 눌리는지, 감춘 버튼이 초점을 받지
// 못하는 것은 jsdom이 몰라 e2e/gameMenu.spec.ts가 본다. 폭이 바뀔 때의 초점은 App.narrowFocus.test.tsx에 있다.

const PHONE = 390
const DESKTOP = 1440
const MAIL = { type: 'mail:composing', recipient: '철수' }
const DIALOG = { type: 'family:composing', step: 'leave' }
const NAMES = ['지도', '소지품', '방', '주문', '도움말', '설정'] as const

let viewport: FakeViewport

beforeEach(() => {
  viewport = stubViewport(PHONE)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

interface EnteredOptions {
  /** 방 정보를 받았는지. */
  room?: boolean
  /** 배운 주문. null이면 목록을 아직 모른다. */
  spells?: Parameters<typeof spellsEvent> | null
}

function renderEntered({ room = true, spells = [BOLT] }: EnteredOptions = {}) {
  const send = vi.fn<(data: string) => void>()
  const socket: SocketLike = { ...makeFakeSocket(), send }
  render(<App socketFactory={() => socket} onLogout={() => Promise.resolve(false)} />)
  driveToEntered(socket)
  if (room) emit(socket, roomEvent(makeRoom({ exits: ['동', '북'] })))
  if (spells !== null) emit(socket, spellsEvent(...spells))
  send.mockClear()
  const frames = () => send.mock.calls.map(([data]) => JSON.parse(data) as { type: string })
  return { user: userEvent.setup(), socket, frames }
}

const button = (name: string) => screen.getByRole('button', { name })
const panel = (id: string) => {
  const element = document.getElementById(id)
  if (element === null) throw new Error(`요소가 없다: ${id}`)
  return element
}
const mapDialog = () => screen.queryByRole('dialog', { name: '지역 지도' })
const focus = (element: HTMLElement) => act(() => element.focus())

describe('App 메뉴의 모양', () => {
  it('닫힌 채로 시작하고, 열면 이름이 `닫기`로 바뀌며 초점은 메뉴에 있다', async () => {
    const { user } = renderEntered()
    expect(menuButton()).toHaveTextContent('메뉴')
    expect(menuButton()).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('group', { name: '메뉴' })).not.toBeInTheDocument()

    await user.click(menuButton())

    expect(menuButton()).toHaveTextContent('닫기')
    expect(menuButton()).toHaveAttribute('aria-expanded', 'true')
    expect(menuButton()).toHaveFocus()
  })

  it('`aria-controls`는 묶음이 있는 동안만 붙어 그 묶음을 가리킨다', async () => {
    const { user } = renderEntered()
    expect(menuButton()).not.toHaveAttribute('aria-controls')

    await user.click(menuButton())
    expect(menuGroup().id).not.toBe('')
    expect(menuButton()).toHaveAttribute('aria-controls', menuGroup().id)

    await user.click(menuButton())
    expect(menuButton()).not.toHaveAttribute('aria-controls')
  })

  it('묶음은 메뉴 바로 뒤이고 Tab은 지도부터 설정까지 간다', async () => {
    const { user } = renderEntered()
    openMenu()
    expect(menuButton().nextElementSibling).toBe(menuGroup())
    const items = within(menuGroup()).getAllByRole('button')
    expect(items.map((it) => it.textContent)).toEqual(NAMES)

    for (const name of NAMES) {
      await user.tab()
      expect(menuItem(name)).toHaveFocus()
    }
  })

  it('넓은 화면에는 없다', () => {
    viewport.resize(DESKTOP)
    renderEntered()
    expect(queryMenuButton()).not.toBeInTheDocument()
  })
})

describe('App 메뉴를 닫는 때', () => {
  it('`닫기`를 누르면 닫히고 초점은 메뉴에 남는다', async () => {
    const { user } = renderEntered()
    await user.click(menuButton())
    await user.click(menuButton())

    expect(isMenuOpen()).toBe(false)
    expect(menuButton()).toHaveFocus()
  })

  it.each(NAMES)('%s을 고르면 닫힌다', (name) => {
    renderEntered()
    pickMenu(name)
    expect(isMenuOpen()).toBe(false)
  })

  it('바깥을 누르면 닫히고, 누른 자리에도 그대로 간다', async () => {
    const { user, frames } = renderEntered()
    await user.click(menuButton())

    await user.click(button('동'))

    expect(isMenuOpen()).toBe(false)
    expect(frames()).toEqual([expect.objectContaining({ type: 'world:move', direction: '동' })])
  })

  it('묶음에 초점을 둔 채 바깥을 누르면 초점은 메뉴로 간다', () => {
    renderEntered()
    focus(menuItem('방'))

    fireEvent.pointerDown(screen.getByRole('log', { name: '기록' }))

    expect(isMenuOpen()).toBe(false)
    expect(menuButton()).toHaveFocus()
  })

  it('묶음의 안쪽을 누르면 닫지 않고 초점도 그대로다', async () => {
    const { user } = renderEntered()
    focus(menuItem('방'))

    await user.click(menuGroup())

    expect(isMenuOpen()).toBe(true)
    expect(menuItem('방')).toHaveFocus()
  })

  it('Esc는 메뉴만 닫고, 묶음에 있던 초점은 메뉴로 간다', async () => {
    const { user } = renderEntered()
    await user.type(input(), '쓰던 글')
    focus(menuItem('도움말'))

    await user.keyboard('{Escape}')

    expect(isMenuOpen()).toBe(false)
    expect(menuButton()).toHaveFocus()
    expect(input()).toHaveValue('쓰던 글')
  })

  it('이벤트가 메뉴 밖에서 나도 Esc로 닫힌다', () => {
    renderEntered()
    openMenu()

    fireEvent.keyDown(screen.getByRole('log', { name: '기록' }), { key: 'Escape' })

    expect(isMenuOpen()).toBe(false)
  })

  it('누르고 있는 Esc는 입력줄의 글을 지우지 않고, 뗀 뒤에 누르면 지운다', () => {
    renderEntered()
    fireEvent.change(input(), { target: { value: '쓰던 글' } })
    openMenu()

    fireEvent.keyDown(input(), { key: 'Escape' })
    expect(isMenuOpen()).toBe(false)
    fireEvent.keyDown(input(), { key: 'Escape', repeat: true })
    expect(input()).toHaveValue('쓰던 글')

    fireEvent.keyUp(input(), { key: 'Escape' })
    fireEvent.keyDown(input(), { key: 'Escape' })
    expect(input()).toHaveValue('')
  })

  it('글자를 조합하는 중의 Esc로는 닫지 않는다', () => {
    renderEntered()
    openMenu()
    fireEvent.keyDown(input(), { key: 'Escape', isComposing: true })
    expect(isMenuOpen()).toBe(true)
  })

  it('빈 곳으로 초점을 놓아도 닫힌다', () => {
    renderEntered()
    openMenu()

    act(() => menuButton().blur())

    expect(isMenuOpen()).toBe(false)
  })

  it('초점이 메뉴와 묶음을 벗어나면 닫힌다', async () => {
    const { user } = renderEntered()
    focus(menuItem('설정'))
    expect(isMenuOpen()).toBe(true)

    await user.tab()

    expect(isMenuOpen()).toBe(false)
    expect(menuButton()).not.toHaveFocus()
    expect(document.body).not.toHaveFocus()
  })

  it('창이 초점을 잃은 것으로는 닫지 않는다', () => {
    renderEntered()
    focus(menuItem('방'))
    // 창이 초점을 잃으면 blur가 오지만 요소는 여전히 activeElement다.
    fireEvent.blur(menuItem('방'))
    expect(isMenuOpen()).toBe(true)
  })

  it('글쓰기 칸이 열리면 닫히고 초점은 칸에 있으며, 칸을 닫아도 다시 열리지 않는다', () => {
    const { socket } = renderEntered()
    focus(menuItem('방'))

    emit(socket, MAIL)
    expect(isMenuOpen()).toBe(false)
    expect(screen.getByRole('textbox', { name: '내용' })).toHaveFocus()

    fireEvent.click(button('그만두기'))
    expect(isMenuOpen()).toBe(false)
  })

  it('지도가 열리면 닫히고, 지도를 닫아도 다시 열리지 않는다', () => {
    const { socket } = renderEntered()
    pickMenu('지도')
    openMenu()

    emit(socket, mapEvent())
    expect(mapDialog()).toHaveFocus()
    expect(isMenuOpen()).toBe(false)

    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(mapDialog()).toBeNull()
    expect(isMenuOpen()).toBe(false)
  })

  it('지도를 기다리는 중의 Esc는 메뉴만 닫고 기다림은 그대로 둔다', () => {
    const { socket } = renderEntered()
    pickMenu('지도')
    openMenu()

    fireEvent.keyDown(menuButton(), { key: 'Escape' })
    expect(isMenuOpen()).toBe(false)

    emit(socket, mapEvent())
    expect(mapDialog()).toBeInTheDocument()
  })

  it('넓어졌다가 다시 좁아지면 닫혀 있다', () => {
    renderEntered()
    openMenu()
    viewport.resize(DESKTOP)
    expect(screen.queryByRole('group', { name: '메뉴' })).not.toBeInTheDocument()
    viewport.resize(PHONE)
    expect(isMenuOpen()).toBe(false)
  })

  it('게임 화면이 사라졌다가 다시 들어오면 닫혀 있다', () => {
    const { socket } = renderEntered()
    openMenu()
    disconnect(socket)
    fireEvent.click(button('끊김, 눌러서 다시 연결'))
    driveToSelecting(socket)
    expect(screen.queryByRole('group', { name: '메뉴' })).not.toBeInTheDocument()

    emit(socket, { type: 'session:entered', characterId: 'c1' })
    expect(isMenuOpen()).toBe(false)
  })
})

describe('App 메뉴의 버튼이 하는 일', () => {
  it('지도는 지도를 청하고, 답이 오면 열리고, 닫으면 초점이 메뉴로 간다', async () => {
    const { user, socket, frames } = renderEntered()
    await user.click(menuItem('지도'))
    expect(frames()).toEqual([expect.objectContaining({ type: 'map:view' })])
    expect(commandTexts()).toEqual(['지도'])
    expect(menuButton()).toHaveFocus()

    emit(socket, mapEvent())
    expect(mapDialog()).toHaveFocus()

    await user.keyboard('{Escape}')
    expect(mapDialog()).toBeNull()
    expect(menuButton()).toHaveFocus()
  })

  it.each([
    ['소지품', 'self-panel'],
    ['방', 'room-panel'],
    ['설정', 'settings-panel'],
  ] as const)('%s은 패널을 열고, 패널은 초점을 갖고 열린 채로 있다', async (name, id) => {
    const { user, frames } = renderEntered()
    await user.click(menuItem(name))
    expect(panel(id)).toBeVisible()
    expect(panel(id)).toHaveFocus()

    // 키보드로 고르면 초점이 있던 버튼이 묶음과 함께 사라진다.
    await user.keyboard('{Escape}')
    focus(menuItem(name))
    await user.keyboard('{Enter}')
    expect(panel(id)).toBeVisible()
    expect(panel(id)).toHaveFocus()
    expect(frames()).toEqual([])
  })

  it('도움말은 친 것과 같고, 전체 탭을 보이며 쓰던 글을 지우지 않는다', async () => {
    const { user, frames } = renderEntered()
    await user.type(input(), '쓰던 글')
    await user.click(button('전투'))

    await user.click(menuItem('도움말'))

    expect(frames()).toEqual([
      expect.objectContaining({ type: 'info:query', action: 'help', topic: '' }),
    ])
    expect(commandTexts()).toEqual(['도움말'])
    expect(button('전체')).toHaveAttribute('aria-pressed', 'true')
    expect(input()).toHaveValue('쓰던 글')
    expect(menuButton()).toHaveFocus()

    await user.clear(input())
    await user.keyboard('{ArrowUp}')
    expect(input()).toHaveValue('도움말')
  })

  const disabledNames = () => NAMES.filter((name) => (menuItem(name) as HTMLButtonElement).disabled)

  it('방 정보가 오기 전에도 모두 쓸 수 있다', () => {
    renderEntered({ room: false })
    expect(disabledNames()).toEqual([])
  })

  it.each<[string, (socket: SocketLike) => void, readonly MenuItemName[]]>([
    ['미연결이면 지도와 도움말', disconnect, ['지도', '도움말']],
    ['한 줄 대화 중이면 주문과 도움말', (socket) => emit(socket, DIALOG), ['주문', '도움말']],
  ])('%s을 못 쓴다', (_name, block, blocked) => {
    const { socket, frames } = renderEntered()
    block(socket)

    expect(menuButton()).toBeEnabled()
    expect(disabledNames()).toEqual(blocked)
    for (const name of blocked) fireEvent.click(menuItem(name))
    expect(isMenuOpen()).toBe(true)
    expect(frames()).toEqual([])
  })

  it.each<[MenuItemName, string, (socket: SocketLike) => void]>([
    ['지도', '연결이 끊겨', disconnect],
    ['주문', '한 줄 대화가 열려', (socket) => emit(socket, DIALOG)],
    ['도움말', '한 줄 대화가 열려', (socket) => emit(socket, DIALOG)],
  ])('초점이 있던 %s을 %s 못 쓰게 되면 초점은 메뉴로 가고 메뉴는 열려 있다', (...args) => {
    const [name, , block] = args
    const { socket } = renderEntered()
    focus(menuItem(name))

    block(socket)

    expect(isMenuOpen()).toBe(true)
    expect(menuItem(name)).toBeDisabled()
    expect(menuButton()).toHaveFocus()
  })
})

describe('App 메뉴의 주문', () => {
  const drawer = () => screen.queryByRole('group', { name: '주문 고르기' })

  it('추천 줄에는 없다', () => {
    renderEntered()
    const bar = screen.getByRole('group', { name: '이어 쓸 말' })
    expect(within(bar).queryByRole('button', { name: '주문' })).not.toBeInTheDocument()
    expect(menuItem('주문')).toBeEnabled()
  })

  it.each([
    ['누르면', async (user: UserEvent) => user.click(menuItem('주문'))],
    [
      '키보드로 고르면',
      async (user: UserEvent) => {
        focus(menuItem('주문'))
        await user.keyboard('{Enter}')
      },
    ],
  ])('%s 서랍을 여닫고, 초점은 메뉴에 남는다', async (_name, choose) => {
    const { user, frames } = renderEntered()
    expect(menuItem('주문')).toHaveAttribute('aria-expanded', 'false')

    await choose(user)
    expect(isMenuOpen()).toBe(false)
    expect(drawer()).toBeVisible()
    expect(menuButton()).toHaveFocus()
    expect(menuItem('주문')).toHaveAttribute('aria-expanded', 'true')

    await choose(user)
    expect(drawer()).not.toBeInTheDocument()
    expect(menuButton()).toHaveFocus()
    expect(menuItem('주문')).toHaveAttribute('aria-expanded', 'false')
    expect(frames()).toEqual([])
  })

  it('여닫음을 알리는 것은 주문뿐이다', () => {
    renderEntered()
    openMenu()
    const told = within(menuGroup())
      .getAllByRole('button')
      .filter((it) => it.hasAttribute('aria-expanded'))
    expect(told).toEqual([menuItem('주문')])
  })

  it.each([
    ['목록을 모르면', null],
    ['배운 주문이 없으면', []],
  ] as const)('%s 못 쓰고, 주문을 배우면 쓸 수 있다', (_name, spells) => {
    const { socket } = renderEntered({ spells: spells === null ? null : [...spells] })
    expect(menuItem('주문')).toBeDisabled()
    expect(menuItem('주문')).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(menuItem('주문'))
    expect(drawer()).not.toBeInTheDocument()

    emit(socket, spellsEvent(BOLT))
    expect(menuItem('주문')).toBeEnabled()
  })

  it('연결이 끊겨도 열 수 있다', () => {
    const { socket } = renderEntered()
    disconnect(socket)
    pickMenu('주문')
    expect(drawer()).toBeVisible()
  })
})

describe('App 메뉴를 이어서 누르기', () => {
  it('메뉴를 이어서 누른 클릭과 누르고 있는 Enter는 한 번만 센다', async () => {
    const { user } = renderEntered()
    await user.dblClick(menuButton())
    expect(isMenuOpen()).toBe(true)

    await user.keyboard('{Enter>3/}')
    expect(isMenuOpen()).toBe(false)
  })

  it('묶음의 버튼을 이어서 누른 클릭은 세지 않는다', () => {
    const { frames } = renderEntered()
    fireEvent.click(menuItem('도움말'), { detail: 2 })
    expect(isMenuOpen()).toBe(true)
    expect(frames()).toEqual([])
  })

  it('도움말에서 Enter를 누르고 있어도 한 번만 보내고 메뉴를 다시 열지 않는다', async () => {
    const { user, frames } = renderEntered()
    focus(menuItem('도움말'))

    await user.keyboard('{Enter>3/}')

    expect(frames()).toHaveLength(1)
    expect(isMenuOpen()).toBe(false)
    expect(menuButton()).toHaveFocus()
  })

  it.each(['캐릭터 설정', '로그아웃', '닫기'])(
    '설정 패널의 %s에서 Enter를 누르고 있어도 메뉴를 열지 않는다',
    async (name) => {
      const { user } = renderEntered()
      openSettings()
      focus(within(panel('settings-panel')).getByRole('button', { name }))

      await user.keyboard('{Enter>3/}')

      expect(panel('settings-panel')).not.toBeVisible()
      expect(menuButton()).toHaveFocus()
      expect(isMenuOpen()).toBe(false)
    },
  )

  it('로그아웃을 이어 누른 둘째 클릭이 메뉴에 떨어져도 열리지 않는다', () => {
    renderEntered()
    openSettings()
    fireEvent.click(button('로그아웃'), { detail: 1 })
    fireEvent.click(menuButton(), { detail: 2 })
    expect(isMenuOpen()).toBe(false)
  })
})

describe('App 패널을 닫은 뒤의 초점', () => {
  const PANELS = [
    ['소지품', 'self-panel'],
    ['방', 'room-panel'],
    ['설정', 'settings-panel'],
  ] as const
  const CLOSES = [
    [
      '닫기',
      (id: string) => fireEvent.click(within(panel(id)).getByRole('button', { name: '닫기' })),
    ],
    ['Esc', (id: string) => fireEvent.keyDown(panel(id), { key: 'Escape' })],
  ] as const
  const cases = PANELS.flatMap(([name, id]) =>
    CLOSES.map(([how, close]) => [name, how, id, close] as const),
  )

  it.each(cases)(
    '%s 패널을 %s로 닫으면 출구 줄이 보인 뒤에 메뉴로 간다',
    (_name, _how, id, close) => {
      renderEntered()
      pickMenu(PANELS.find(([, it]) => it === id)![0])
      // 감춘 줄의 버튼은 브라우저에서 초점을 받지 못한다.
      const seen: string[] = []
      const row = menuButton().closest<HTMLElement>('[role="group"]')!
      menuButton().addEventListener('focus', () => seen.push(getComputedStyle(row).visibility))

      close(id)

      expect(panel(id)).not.toBeVisible()
      expect(menuButton()).toHaveFocus()
      expect(seen).toEqual(['visible'])
    },
  )

  it('방 패널을 연 동안 출구 줄을 감추고 지도와 메뉴가 함께 보이지 않는다', () => {
    renderEntered()
    expect(screen.queryByRole('button', { name: '지도' })).toBeNull()

    pickMenu('방')
    expect(menuButton()).not.toBeVisible()
    expect(screen.queryByRole('list', { name: '출구' })?.closest('#room-panel')).not.toBeNull()
    expect(panel('room-panel')).toContainElement(button('지도'))

    fireEvent.keyDown(panel('room-panel'), { key: 'Escape' })
    expect(menuButton()).toBeVisible()
    expect(screen.queryByRole('button', { name: '지도' })).toBeNull()
  })

  it('입력줄로 옮겨 닫힌 뒤 다른 패널을 열어도 초점을 메뉴로 가져오지 않는다', () => {
    renderEntered()
    pickMenu('소지품')
    focus(input())
    expect(panel('self-panel')).not.toBeVisible()
    expect(input()).toHaveFocus()

    pickMenu('설정')
    expect(panel('settings-panel')).toHaveFocus()
  })
})
