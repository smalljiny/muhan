import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { App } from './App'
import { driveToEntered, emit, makeFakeSocket } from './test/appHarness.testutil'
import { isMenuOpen, menuButton, menuItem } from './test/gameMenu.testutil'
import { inventorySnapshotEvent, makeItemView } from './test/inventoryFixtures.testutil'
import { makeRoom, roomEvent } from './test/roomFixtures.testutil'
import { stubViewport } from './test/viewport.testutil'

// 글쓰기 칸이 열린 동안의 화면과 초점(web-client-compose-box 스펙 §3.6). jsdom은 inert의 동작을 흉내 내지 않아
// 여기서는 속성만 보고, 누르거나 초점이 갈 수 없는 것은 e2e/composeBox.spec.ts가 본다.

const PHONE = 390
const DESKTOP = 1440

const MAIL = { type: 'mail:composing', recipient: '철수' }
const BOARD = { type: 'board:composing' }

afterEach(() => {
  vi.unstubAllGlobals()
})

function renderAt(width: number) {
  stubViewport(width)
  const user = userEvent.setup()
  const socket = makeFakeSocket()
  const { unmount } = render(<App socketFactory={() => socket} />)
  driveToEntered(socket)
  emit(socket, roomEvent(makeRoom({ exits: ['동', '북'] })))
  emit(socket, inventorySnapshotEvent('entry', [makeItemView()]))
  return { user, socket, unmount }
}

const input = () => screen.getByRole('textbox', { name: '명령' })
const body = () => screen.getByRole('textbox', { name: '내용' })
const title = () => screen.getByRole('textbox', { name: '제목' })
const button = (name: string) => screen.getByRole('button', { name })
const write = (text: string) => fireEvent.change(body(), { target: { value: text } })
const closed = () => screen.queryByRole('textbox', { name: '내용' }) === null

function byId(id: string): HTMLElement {
  const element = document.getElementById(id)
  if (element === null) throw new Error(`요소가 없다: ${id}`)
  return element
}

const details = () => screen.getByText('추가 입력').closest('details')
const inertAreas = () => [...document.querySelectorAll('[inert]')]

/** 폭마다 막는 영역. 넓은 화면에는 `메뉴`가 든 출구 줄과 `설정` 패널이 없고 좁은 화면에는 추가 입력이 없다. */
const BLOCKED = {
  [DESKTOP]: () => [byId('self-panel'), details(), byId('room-panel')],
  [PHONE]: () => [
    byId('self-panel'),
    screen.getByRole('group', { name: '이동' }),
    byId('room-panel'),
    byId('settings-panel'),
  ],
}

describe('App 글을 쓰는 동안 막는 영역', () => {
  it.each([
    [DESKTOP, '편지', MAIL],
    [DESKTOP, '게시글', BOARD],
    [PHONE, '편지', MAIL],
    [PHONE, '게시글', BOARD],
  ] as const)('폭 %i, %s: 정한 영역만 막고 칸을 닫으면 푼다', async (width, _name, event) => {
    const { user, socket } = renderAt(width)
    expect(inertAreas()).toEqual([])

    emit(socket, event)
    expect(inertAreas()).toEqual(BLOCKED[width]())

    await user.click(button('그만두기'))
    expect(inertAreas()).toEqual([])
  })

  it.each([DESKTOP, PHONE])(
    '폭 %i: 로그, 탭, 머리글, 오류 배너, `도망`, 칸은 쓸 수 있다',
    (width) => {
      const { socket } = renderAt(width)
      emit(socket, MAIL)
      emit(socket, { type: 'error', code: 'internal', message: '잠시 뒤 다시 하세요.' })
      expect(inertAreas()).not.toEqual([])

      for (const usable of [
        screen.getByRole('log', { name: '기록' }),
        screen.getByRole('group', { name: '보기' }),
        screen.getByRole('banner'),
        screen.getByRole('alert'),
        button('도망'),
        body(),
        button('그만두기'),
      ]) {
        expect(usable.closest('[inert]')).toBeNull()
      }
    },
  )

  it.each([DESKTOP, PHONE])('폭 %i: 연결이 끊기면 칸을 닫고 푼다', (width) => {
    const { socket } = renderAt(width)
    emit(socket, MAIL)
    expect(inertAreas()).not.toEqual([])

    act(() => socket.onclose?.(new CloseEvent('close')))

    expect(closed()).toBe(true)
    expect(inertAreas()).toEqual([])
  })

  it.each([
    ['대장간', { type: 'forge:composing', variant: 'forge', classBarred: false }],
    ['주문 제작', { type: 'forge:composing', variant: 'newforge', classBarred: false }],
    ['직업전환', { type: 'progress:classChangeComposing' }],
    [
      '투표',
      { type: 'vote:composing', revision: 3, questions: ['첫째', '둘째'], alreadyVoted: false },
    ],
    ['패거리', { type: 'family:composing', step: 'leave' }],
  ])('한 줄로 받는 %s에서는 아무것도 막지 않고 초점도 옮기지 않는다', (_name, event) => {
    for (const width of [DESKTOP, PHONE]) {
      const { socket, unmount } = renderAt(width)
      emit(socket, event)

      // 한 줄 대화가 열렸다. 이때는 `설정`을, 좁은 화면에서는 닫힌 패널의 `캐릭터 설정`을 못 쓴다.
      const options = width === PHONE ? '캐릭터 설정' : '설정'
      expect(screen.getByRole('button', { name: options, hidden: true })).toBeDisabled()
      expect(closed()).toBe(true)
      expect(inertAreas()).toEqual([])
      expect(input()).not.toHaveFocus()
      unmount()
    }
  })
})

describe('App 글쓰기와 좁은 화면의 패널', () => {
  it.each([
    ['방', 'room-panel'],
    ['소지품', 'self-panel'],
    ['설정', 'settings-panel'],
  ] as const)('열려 있던 %s 패널을 닫고 초점은 칸에 둔다', async (name, id) => {
    const { user, socket } = renderAt(PHONE)
    await user.click(menuItem(name))
    expect(byId(id)).toBeVisible()

    emit(socket, MAIL)

    expect(byId(id)).not.toBeVisible()
    expect(body()).toHaveFocus()

    // 칸을 닫아도 다시 열리지 않는다.
    await user.click(button('그만두기'))
    expect(byId(id)).not.toBeVisible()
  })

  it('쓰는 동안에는 메뉴를 눌러도 열리지 않는다', () => {
    const { socket } = renderAt(PHONE)
    emit(socket, MAIL)

    fireEvent.click(menuButton())

    expect(isMenuOpen()).toBe(false)
    expect(screen.queryByRole('group', { name: '메뉴' })).not.toBeInTheDocument()
    expect(body()).toHaveFocus()
  })
})

describe('App 칸을 열 때의 초점', () => {
  it.each([DESKTOP, PHONE])('폭 %i: 편지는 내용, 게시글은 제목에 둔다', (width) => {
    const { socket } = renderAt(width)
    act(() => input().focus())

    emit(socket, MAIL)
    expect(body()).toHaveFocus()

    emit(socket, BOARD)
    expect(title()).toHaveFocus()
  })

  it('쓰는 중에 새 쓰기 허락이 오면 새 칸에 둔다', () => {
    const { socket } = renderAt(DESKTOP)
    emit(socket, MAIL)
    act(() => screen.getByRole('log', { name: '기록' }).focus())

    emit(socket, { ...MAIL, recipient: '영희' })

    expect(body()).toHaveFocus()
  })
})

describe('App 칸을 닫을 때의 초점', () => {
  /** 치던 글이 있는 채로 편지를 쓰기 시작해 보낼 수 있는 글까지 쓴다. */
  async function composeAt(width: number, event: object = MAIL) {
    const { user, socket } = renderAt(width)
    await user.type(input(), '사과 버')
    emit(socket, event)
    write('안녕')
    return { user, socket }
  }

  function expectInputFocused() {
    expect(closed()).toBe(true)
    expect(input()).toHaveFocus()
    const { value, selectionStart, selectionEnd } = input() as HTMLInputElement
    expect([value, selectionStart, selectionEnd]).toEqual(['사과 버', 4, 4])
  }

  it.each(['보내기', '그만두기'])('넓은 화면에서 `%s`를 누르면 입력줄에 둔다', async (name) => {
    const { user } = await composeAt(DESKTOP)
    await user.click(button(name))
    expectInputFocused()
  })

  it.each(['보내기', '그만두기'])(
    '좁은 화면에서 손가락으로 `%s`를 누르면 입력줄에 두지 않는다',
    async (name) => {
      const { user } = await composeAt(PHONE)
      await user.click(button(name))
      expect(closed()).toBe(true)
      expect(input()).not.toHaveFocus()
    },
  )

  it.each(['보내기', '그만두기'])(
    '좁은 화면에서도 키보드로 `%s`를 누르면 입력줄에 둔다',
    async (name) => {
      const { user } = await composeAt(PHONE)
      act(() => button(name).focus())
      await user.keyboard('{Enter}')
      expectInputFocused()
    },
  )

  it.each([
    [DESKTOP, '편지의 `.`', MAIL, '.'],
    [PHONE, '편지의 `.`', MAIL, '.'],
    [PHONE, '게시글의 `!!`', BOARD, '!!'],
  ])('폭 %i: %s 줄로 닫으면 입력줄에 둔다', async (width, _name, event, line) => {
    const { user } = await composeAt(width, event)
    await user.type(body(), `{Enter}${line}{Enter}`)
    expectInputFocused()
  })

  it.each([
    ['연결이 끊기면', null],
    ['캐릭터가 바뀌면', { type: 'session:entered', characterId: 'c2' }],
    ['한 줄 대화가 열리면', { type: 'family:composing', step: 'leave' }],
  ])('좁은 화면에서도 %s 입력줄에 둔다', async (_name, event) => {
    const { socket } = await composeAt(PHONE)
    if (event === null) act(() => socket.onclose?.(new CloseEvent('close')))
    else emit(socket, event)
    expectInputFocused()
  })

  it('손가락으로 닫은 것은 다음에 닫을 때 남지 않는다', async () => {
    const { user, socket } = await composeAt(PHONE)
    await user.click(button('그만두기'))
    expect(input()).not.toHaveFocus()

    emit(socket, MAIL)
    write('안녕')
    await user.type(body(), '{Enter}.{Enter}')

    expectInputFocused()
  })
})
