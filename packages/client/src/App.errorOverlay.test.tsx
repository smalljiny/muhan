import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { App } from './App'
import { driveToEntered, driveToSelecting, emit, makeFakeSocket } from './test/appHarness.testutil'
import { mapEvent } from './test/mapFixtures.testutil'
import { gameLog } from './test/optionsTable.testutil'
import { mapButton, openMap } from './test/regionMapApp.testutil'
import { makeRoom, roomEvent } from './test/roomFixtures.testutil'
import { stubViewport } from './test/viewport.testutil'
import type { SocketLike } from './transport/wsClient'

// 오류와 로그아웃 실패의 배너가 화면마다 어느 칸에 있는지(quiet-rule-rejections 스펙 §3.1). 겹친 자리와 크기는
// e2e/errorOverlay.spec.ts가 잰다.

const ERROR = { type: 'error', code: 'internal', message: '잠시 뒤 다시 하세요.' }
const LOGOUT_FAILED = '로그아웃하지 못했습니다. 다시 시도해 주세요.'

beforeEach(() => {
  stubViewport(1440)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const tabs = () => screen.getByRole('group', { name: '보기' })

/** 두 배너가 함께 뜬 화면. */
async function renderFailed(drive: (socket: SocketLike) => void) {
  const user = userEvent.setup()
  const socket = makeFakeSocket()
  render(<App socketFactory={() => socket} onLogout={() => Promise.resolve(false)} />)
  drive(socket)
  emit(socket, ERROR)
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: '로그아웃' }))
    await Promise.resolve()
  })
  return { user, socket }
}

/** 두 배너와 element를 함께 담은 가장 작은 칸. 배너는 로그아웃 실패, 오류의 차례로 하나씩만 있다. */
function areaSharedWith(element: HTMLElement): HTMLElement {
  const alerts = screen.getAllByRole('alert')
  expect(alerts.map((alert) => alert.querySelector('div')?.textContent)).toEqual([
    LOGOUT_FAILED,
    `오류가 발생했습니다. ${ERROR.message}`,
  ])
  for (const alert of alerts) {
    expect(within(alert).getByRole('button', { name: '닫기' })).toBeEnabled()
  }
  let area = element.parentElement
  while (area !== null && !alerts.every((alert) => area?.contains(alert))) {
    area = area.parentElement
  }
  if (area === null) throw new Error('함께 담은 칸이 없다')
  return area
}

/** 다시 만들지 않은 같은 요소다. */
function expectSameElements(after: readonly HTMLElement[], before: readonly HTMLElement[]) {
  expect(after).toHaveLength(before.length)
  for (const [index, element] of after.entries()) expect(element).toBe(before[index])
}

describe('App 오류 배너의 자리', () => {
  it('진입하기 전에는 머리글을 뺀 본문의 칸에 있다', async () => {
    await renderFailed(driveToSelecting)

    expect(areaSharedWith(screen.getByRole('main'))).not.toContainElement(
      screen.getByRole('banner'),
    )
  })

  it('화면이 바뀌어도 진입 화면의 배너를 다시 만들지 않는다', async () => {
    const { user } = await renderFailed(driveToSelecting)
    const alerts = screen.getAllByRole('alert')

    await user.click(screen.getByRole('button', { name: '새 캐릭터 만들기' }))

    expect(screen.getByRole('heading', { name: '새 캐릭터' })).toBeInTheDocument()
    expectSameElements(screen.getAllByRole('alert'), alerts)
  })

  it('게임에서는 탭 줄을 뺀 로그의 스크롤 칸에 있고, 탭을 바꿔도 다시 만들지 않는다', async () => {
    const { user } = await renderFailed(driveToEntered)
    const alerts = screen.getAllByRole('alert')

    expect(areaSharedWith(gameLog())).not.toContainElement(tabs())

    await user.click(within(tabs()).getByRole('button', { name: '전투' }))
    expectSameElements(screen.getAllByRole('alert'), alerts)
    expect(areaSharedWith(gameLog())).not.toContainElement(tabs())
  })

  it('넓은 화면에서 지도를 열면 지도의 내용에 있고, 닫으면 로그로 돌아온다', async () => {
    const { user, socket } = await renderFailed((it) => {
      driveToEntered(it)
      emit(it, roomEvent(makeRoom()))
    })
    await user.click(mapButton())
    emit(socket, mapEvent())
    // 지도를 연 답이 앞의 일시 오류를 지웠다.
    expect(screen.getByRole('alert')).toHaveTextContent(LOGOUT_FAILED)
    emit(socket, ERROR)

    const area = areaSharedWith(within(openMap()).getByRole('img'))
    expect(openMap()).toContainElement(area)
    for (const above of [
      within(openMap()).getByRole('heading', { level: 2 }),
      within(openMap()).getByRole('group', { name: '지도 조작' }),
    ]) {
      expect(area).not.toContainElement(above)
    }

    await user.keyboard('{Escape}')
    expect(areaSharedWith(gameLog())).not.toContainElement(tabs())
  })
})
