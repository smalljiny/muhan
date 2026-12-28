import { fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { emit } from './test/appHarness.testutil'
import { gameLog, OPTIONS, SHOP } from './test/optionsTable.testutil'
import { map, openMap, mapButton, renderGame } from './test/regionMapApp.testutil'
import { stubViewport } from './test/viewport.testutil'

// 열린 지역 지도에 가려진 로그와 방 패널(region-map-exploration 스펙 §3.6).

beforeEach(() => {
  stubViewport(1440)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('App 지역 지도에 가려진 곳', () => {
  const tabGroup = () => screen.getByRole('group', { name: '보기' })
  /** 로그와 탭에서 Tab으로 갈 수 있는 요소. */
  const tabStops = () =>
    [tabGroup(), gameLog()]
      .flatMap((it) => [it, ...it.querySelectorAll<HTMLElement>('button, [tabindex]')])
      .filter((it) => it.tabIndex >= 0 && it.closest('[inert]') === null)

  it('열려 있는 동안 Tab으로 가지 않고, 그 사이 온 표도 그렇고, 닫으면 돌아온다', async () => {
    localStorage.clear()
    const { user, socket, byButton, answer } = renderGame()
    emit(socket, SHOP)
    const before = tabStops()
    // 탭 셋, 로그, 상품 하나, 처음 안내의 `다시 보지 않기`다.
    expect(before).toHaveLength(6)
    await byButton()
    answer()
    expect(tabStops()).toEqual([])

    emit(socket, OPTIONS)
    expect(tabStops()).toEqual([])

    await user.keyboard('{Escape}')
    expect(tabStops()).toEqual(expect.arrayContaining(before))
    expect(tabStops().length).toBeGreaterThan(before.length)
  })

  it('로그는 막지 않아 그 사이 온 줄도 읽힌다', async () => {
    const { socket, byButton, answer } = renderGame()
    await byButton()
    answer()

    emit(socket, SHOP)

    expect(gameLog().closest('[inert]')).toBeNull()
    expect(within(gameLog()).getByText('단검')).toBeInTheDocument()
  })

  it('좁은 화면에서 연 방 패널은 지도가 열린 동안 감추고, 닫으면 다시 보인다', async () => {
    vi.unstubAllGlobals()
    stubViewport(390)
    const { user, byButton, answer } = renderGame()
    const panel = () => document.getElementById('room-panel')
    await user.click(screen.getByRole('button', { name: '방' }))
    await byButton()
    expect(panel()).toBeVisible()
    answer()
    expect(panel()).not.toBeVisible()
    expect(openMap()).toHaveFocus()

    await user.keyboard('{Escape}')
    expect(panel()).toBeVisible()
    expect(mapButton()).toHaveFocus()
  })

  it('좁은 화면에서 감춘 방 패널을 초점 없이 `방`을 눌러 열어도 지도를 닫고 보인다', async () => {
    vi.unstubAllGlobals()
    stubViewport(390)
    const { user, byButton, answer } = renderGame()
    await user.click(screen.getByRole('button', { name: '방' }))
    await byButton()
    answer()

    // 누른 버튼에 초점을 주지 않는 브라우저를 흉내 낸다.
    fireEvent.click(screen.getByRole('button', { name: '방' }))

    expect(map()).toBeNull()
    expect(document.getElementById('room-panel')).toBeVisible()
  })

  it.each([
    ['방', 'room-panel'],
    ['나 · 소지품', 'self-panel'],
  ])('좁은 화면에서 `%s` 패널을 열면 지도를 닫고 초점은 패널에 둔다', async (name, id) => {
    vi.unstubAllGlobals()
    stubViewport(390)
    const { user, byCommand, answer } = renderGame()
    await byCommand()
    answer()
    expect(map()).not.toBeNull()

    await user.click(screen.getByRole('button', { name }))

    expect(map()).toBeNull()
    expect(document.getElementById(id)).toHaveFocus()
  })

  it('답을 기다리는 사이 패널을 열어도 답이 오면 연다', async () => {
    vi.unstubAllGlobals()
    stubViewport(390)
    const { user, byCommand, answer } = renderGame()
    await byCommand()
    await user.click(screen.getByRole('button', { name: '방' }))

    answer()

    expect(openMap()).toHaveFocus()
  })

  it('넓은 화면의 방 패널은 가리지 않으므로 감추지 않는다', async () => {
    const { byButton, answer } = renderGame()
    await byButton()
    answer()

    expect(document.getElementById('room-panel')).toBeVisible()
  })
})
