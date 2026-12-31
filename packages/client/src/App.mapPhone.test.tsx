import { act, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { emit } from './test/appHarness.testutil'
import { isMenuOpen, menuButton, menuItem } from './test/gameMenu.testutil'
import { disconnect, gameLog, input } from './test/optionsTable.testutil'
import { map, mapButton, openMap, renderGame } from './test/regionMapApp.testutil'
import { makeStats, statsEvent } from './test/statsFixtures.testutil'
import { stubViewport, type FakeViewport } from './test/viewport.testutil'

// 좁은 화면에서 화면 전체로 여는 지역 지도(region-map-exploration 스펙 §3.7). 실제로 덮는지는 e2e/regionMapPhone.spec.ts가 본다.

const PHONE = 390
const DESKTOP = 1440

let viewport: FakeViewport

beforeEach(() => {
  viewport = stubViewport(PHONE)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const roomPanel = () => document.getElementById('room-panel')
const openRoomPanel = (user: ReturnType<typeof renderGame>['user']) => user.click(menuItem('방'))

/** 지도 밖에서 글이나 조작을 가졌는데 막히지 않은 요소. */
const reachableBehind = () =>
  [
    ...document.querySelectorAll<HTMLElement>('header, button, input, summary, a, p, [role]'),
  ].filter(
    (it) => !openMap().contains(it) && !it.contains(openMap()) && it.closest('[inert]') === null,
  )

describe('App 화면 전체로 연 지역 지도', () => {
  it('이름이 있는 모달이고, 머리글부터 패널까지 뒤의 것을 모두 막았다가 닫으면 푼다', async () => {
    const { user, socket, byButton, answer } = renderGame()
    emit(socket, statsEvent(makeStats()))
    await openRoomPanel(user)
    await byButton()
    answer()

    expect(openMap()).toHaveRole('dialog')
    expect(openMap()).toHaveAttribute('aria-modal', 'true')
    expect(openMap()).toHaveFocus()
    expect(openMap().closest('[inert]')).toBeNull()
    expect(reachableBehind()).toEqual([])

    await user.keyboard('{Escape}')
    expect(document.querySelectorAll('[inert]')).toHaveLength(0)
  })

  it('연 사이 온 오류도 지도 뒤에 막혀 있다가, 닫으면 로그 위의 배너로 보인다', async () => {
    const { user, socket, byButton, answer } = renderGame()
    await byButton()
    answer()
    emit(socket, { type: 'error', code: 'internal', message: '잠시 뒤 다시 하세요.' })

    expect(screen.getByRole('alert').closest('[inert]')).toContainElement(gameLog())
    expect(openMap()).not.toContainElement(screen.getByRole('alert'))
    expect(reachableBehind()).toEqual([])

    await user.keyboard('{Escape}')
    expect(screen.getByRole('alert')).toHaveTextContent('잠시 뒤 다시 하세요.')
    expect(screen.getByRole('alert').closest('[inert]')).toBeNull()
  })

  it('연결이 끊기면 닫고 뒤의 화면을 푼다', async () => {
    const { socket, byButton, answer } = renderGame()
    await byButton()
    answer()

    disconnect(socket)

    expect(map()).toBeNull()
    expect(document.querySelectorAll('[inert]')).toHaveLength(0)
    expect(menuButton()).toHaveFocus()
  })

  it('방 패널에서 열면 패널은 연 채로 막히고, Esc는 지도만 닫는다', async () => {
    const { user, byButton, answer } = renderGame()
    await openRoomPanel(user)
    await byButton()
    answer()
    expect(roomPanel()).not.toHaveAttribute('hidden')

    await user.keyboard('{Escape}')

    expect(roomPanel()).toBeVisible()
    expect(mapButton()).toHaveFocus()
  })

  it('답을 기다리는 사이 연 패널도 덮고, 초점을 지도로 옮긴다', async () => {
    const { user, byCommand, answer } = renderGame()
    await byCommand()
    await openRoomPanel(user)

    answer()

    expect(openMap()).toHaveFocus()
    expect(reachableBehind()).toEqual([])
  })

  it('답을 기다리는 사이 글을 쓰기 시작했어도 입력줄이 가려지므로 초점을 옮기고, 닫으면 글이 남아 있다', async () => {
    const { user, byCommand, answer } = renderGame()
    await byCommand()
    await user.type(input(), '북')

    answer()
    expect(openMap()).toHaveFocus()

    await user.keyboard('{Escape}')
    expect(input()).toHaveFocus()
    expect(input()).toHaveValue('북')
  })
})

describe('App 지역 지도를 연 채 폭이 바뀔 때', () => {
  it.each<[string, () => HTMLElement]>([
    ['입력줄', input],
    ['로그', gameLog],
    ['방 패널의 `지도`', mapButton],
  ])('좁아지면 %s에 있던 초점을 지도로 옮기고 뒤를 막는다', async (_name, elsewhere) => {
    viewport.resize(DESKTOP)
    const { byButton, answer } = renderGame()
    await byButton()
    answer()
    act(() => elsewhere().focus())

    viewport.resize(PHONE)

    expect(openMap()).toHaveRole('dialog')
    expect(openMap()).toHaveFocus()
    expect(reachableBehind()).toEqual([])
  })

  it('지도 안의 초점과 보던 지도는 오가도 그대로다', async () => {
    const { byButton, answer } = renderGame()
    await byButton()
    answer()
    const frame = openMap()
    const picker = within(frame).getByRole('combobox')
    act(() => picker.focus())

    for (const width of [DESKTOP, PHONE]) {
      viewport.resize(width)
      expect(openMap()).toBe(frame)
      expect(picker).toHaveFocus()
    }

    viewport.resize(DESKTOP)
    expect(frame).toHaveRole('region')
    expect(input().closest('[inert]')).toBeNull()
  })

  it.each([
    ['좁은 화면의 메뉴에서 열고 넓어진 뒤 닫으면 방 패널의 `지도`', PHONE, DESKTOP, mapButton],
    ['넓은 화면의 방 패널에서 열고 좁아진 뒤 닫으면 메뉴', DESKTOP, PHONE, menuButton],
  ])('%s에 초점이 간다', async (_name, from, to, visible) => {
    viewport.resize(from)
    const { user, byButton, answer } = renderGame()
    await byButton()
    answer()

    viewport.resize(to)
    await user.keyboard('{Escape}')

    expect(visible()).toHaveFocus()
  })

  it('방 패널에서 열고 폭이 갔다가 돌아오면, 패널은 닫혀 있고 메뉴에 초점이 간다', async () => {
    const { user, byButton, answer } = renderGame()
    await openRoomPanel(user)
    await byButton()
    answer()

    viewport.resize(DESKTOP)
    viewport.resize(PHONE)
    await user.keyboard('{Escape}')

    expect(roomPanel()).not.toBeVisible()
    expect(isMenuOpen()).toBe(false)
    expect(menuButton()).toHaveFocus()
  })

  it('명령으로 열었으면 폭이 바뀌어도 입력줄로 돌아간다', async () => {
    const { user, byCommand, answer } = renderGame()
    await byCommand()
    answer()
    viewport.resize(DESKTOP)
    await user.keyboard('{Escape}')
    expect(input()).toHaveFocus()
  })

  it('답을 기다리는 사이 바뀌어도 새 버튼에 있는 초점을 지도가 가져가고, 닫으면 돌려준다', async () => {
    const { user, byButton, answer } = renderGame()
    await byButton()
    viewport.resize(DESKTOP)
    expect(mapButton()).toHaveFocus()

    answer()
    expect(openMap()).toHaveFocus()

    await user.keyboard('{Escape}')
    expect(mapButton()).toHaveFocus()
  })
})
