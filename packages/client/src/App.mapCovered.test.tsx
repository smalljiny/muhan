import { screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { emit } from './test/appHarness.testutil'
import { gameLog, OPTIONS, SHOP } from './test/optionsTable.testutil'
import { openMap, renderGame } from './test/regionMapApp.testutil'
import { stubViewport } from './test/viewport.testutil'

// 넓은 화면에서 열린 지역 지도에 가려진 로그와, 가려지지 않은 방 패널(region-map-exploration 스펙 §3.6). 좁은 화면은 App.mapPhone.test.tsx가 본다.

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

  it('넓은 화면의 방 패널은 가리지 않으므로 감추지 않는다', async () => {
    const { byButton, answer } = renderGame()
    await byButton()
    answer()

    expect(document.getElementById('room-panel')).toBeVisible()
    expect(openMap()).toHaveRole('region')
    expect(openMap()).not.toHaveAttribute('aria-modal')
    expect(document.querySelectorAll('[role="banner"][inert], #room-panel[inert]')).toHaveLength(0)
  })
})
