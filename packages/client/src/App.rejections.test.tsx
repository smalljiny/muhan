import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { App } from './App'
import {
  driveToEntered,
  driveToResumed,
  driveToSelecting,
  emit,
  hello,
  makeFakeSocket,
} from './test/appHarness.testutil'
import { mapEvent } from './test/mapFixtures.testutil'
import { noticeTexts } from './test/noticeRows.testutil'
import { disconnect, gameLog, input } from './test/optionsTable.testutil'
import {
  map,
  mapButton,
  mapOverlays,
  openMap,
  overlayDismissals,
  overlayOf,
} from './test/regionMapApp.testutil'
import { makeRoom, roomEvent } from './test/roomFixtures.testutil'
import { stubViewport } from './test/viewport.testutil'
import type { SocketLike } from './transport/wsClient'

// 거절이 자리마다 어떻게 보이는지(quiet-rule-rejections 스펙 §3.1, §3.3). 진짜 오류가 어느 칸에 있는지는
// App.errorOverlay.test.tsx가, 로그의 탭은 gameLogRows.rejections.test.ts가 본다. 진입하기 전에 받은 거절이 들어간 뒤
// 어느 탭에 있는지는 여기서 본다(entry-rejection-tabs 스펙).

const REJECTED_TEXT = '조금 더 기다리세요.'
const REJECTED = { type: 'error', code: 'rule_rejected', message: REJECTED_TEXT }
const FAILED_TEXT = '잠시 뒤 다시 하세요.'
const FAILED = { type: 'error', code: 'internal', message: FAILED_TEXT }
const FORBIDDEN_TEXT = '할 수 없는 일입니다.'
const FORBIDDEN = { type: 'error', code: 'forbidden', message: FORBIDDEN_TEXT }
const FALLBACK = '오류가 발생했습니다.'
const LOGOUT_FAILED = '로그아웃하지 못했습니다. 다시 시도해 주세요.'

const NOTICE_ON_MAP = { role: null, text: REJECTED_TEXT }
const FAILED_BANNER = { role: 'alert', text: `${FALLBACK} ${FAILED_TEXT}` }
const FORBIDDEN_BANNER = { role: 'alert', text: `권한이 없습니다. ${FORBIDDEN_TEXT}` }
const LOGOUT_BANNER = { role: 'alert', text: LOGOUT_FAILED }

let viewport: ReturnType<typeof stubViewport>

beforeEach(() => {
  viewport = stubViewport(1440)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function renderAt(drive: (socket: SocketLike) => void) {
  const user = userEvent.setup()
  const socket = makeFakeSocket()
  render(<App socketFactory={() => socket} onLogout={() => Promise.resolve(false)} />)
  drive(socket)
  const failLogout = () => user.click(screen.getByRole('button', { name: '로그아웃' }))
  return { user, socket, failLogout }
}

function renderInGame() {
  return renderAt((socket) => {
    driveToEntered(socket)
    emit(socket, roomEvent(makeRoom()))
  })
}

async function renderWithMap() {
  const world = renderInGame()
  await world.user.click(mapButton())
  emit(world.socket, mapEvent())
  expect(openMap()).toBeInTheDocument()
  return world
}

/** 화면의 모든 `닫기`가 든 배너와 안내의 role과 글. 지도를 열지 않은 화면에서만 쓴다. */
const banners = () =>
  screen.queryAllByRole('button', { name: '닫기' }).map(overlayOf)

describe('App 거절의 자리', () => {
  it.each([
    ['entered', driveToEntered],
    ['resumed', driveToResumed],
  ])('게임 중(%s)의 거절은 배너 없이 로그의 `알림` 줄로 한 번 나온다', (_phase, drive) => {
    const { socket } = renderAt(drive)

    emit(socket, REJECTED)

    expect(banners()).toEqual([])
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getAllByText(REJECTED_TEXT)).toHaveLength(1)
    expect(noticeTexts()).toEqual([REJECTED_TEXT])
    expect(document.body).not.toHaveTextContent(FALLBACK)
  })

  it.each<[string, string, (world: Awaited<ReturnType<typeof renderWithMap>>) => unknown]>([
    ['서버의 거절', REJECTED_TEXT, ({ socket }) => emit(socket, REJECTED)],
    ['로컬 거절', '무엇을 버리실려구요?', ({ user }) => user.type(input(), '버려{Enter}')],
  ])('넓은 화면의 지도를 연 채 난 %s은 로그와 지도 위에 보인다', async (_name, text, reject) => {
    const world = await renderWithMap()

    await reject(world)

    expect(noticeTexts()).toEqual([text])
    expect(mapOverlays()).toEqual([{ role: null, text }])
    expect(screen.queryByRole('alert')).toBeNull()
    expect(document.body).not.toHaveTextContent(FALLBACK)

    await world.user.click(overlayDismissals()[0]!)
    expect(mapOverlays()).toEqual([])
    expect(noticeTexts()).toEqual([text])
  })

  it('진입 화면의 거절은 받은 문구만 바로 읽히게 보이고 닫힌다', async () => {
    const { user, socket } = renderAt(driveToSelecting)

    emit(socket, REJECTED)

    expect(banners()).toEqual([{ role: 'alert', text: REJECTED_TEXT }])
    expect(document.body).not.toHaveTextContent(FALLBACK)

    await user.click(screen.getByRole('button', { name: '닫기' }))
    expect(banners()).toEqual([])
  })

  it('휴대폰의 전체 화면 지도를 연 동안 난 거절은 지도에 없고, 방이 바뀐 뒤 닫아도 로그에 있다', async () => {
    viewport.resize(390)
    const { user, socket } = await renderWithMap()
    expect(openMap()).toHaveRole('dialog')

    emit(socket, REJECTED)
    expect(mapOverlays()).toEqual([])
    expect(screen.getAllByText(REJECTED_TEXT)).toHaveLength(1)
    expect(gameLog().closest('[inert]')).not.toBeNull()

    emit(socket, roomEvent(makeRoom({ roomId: 2 })))
    await user.keyboard('{Escape}')
    expect(map()).toBeNull()
    expect(gameLog().closest('[inert]')).toBeNull()
    expect(noticeTexts()).toEqual([REJECTED_TEXT])
  })
})

describe('App 거절과 오류가 이어서 날 때', () => {
  it.each([
    ['진입 화면', () => renderAt(driveToSelecting), banners],
    ['로그', renderInGame, banners],
    ['넓은 화면의 지도', renderWithMap, mapOverlays],
  ])(
    '%s: 거절 뒤에 온 진짜 오류는 안내 문구와 함께 배너로 뜨고 닫힌다',
    async (_place, open, shown) => {
      const { user, socket } = await open()
      emit(socket, REJECTED)

      emit(socket, FAILED)
      expect(shown()).toEqual([FAILED_BANNER])

      const dismiss = within(screen.getByRole('alert')).getByRole('button', { name: '닫기' })
      await user.click(dismiss)
      expect(shown()).toEqual([])
    },
  )

  it('일시 오류가 뜬 동안 거절이 오면 배너가 사라지고 두 문구가 모두 로그에 있다', () => {
    const { socket } = renderInGame()
    emit(socket, FAILED)
    expect(banners()).toEqual([FAILED_BANNER])

    emit(socket, REJECTED)

    expect(banners()).toEqual([])
    expect(noticeTexts()).toEqual([FAILED_TEXT, REJECTED_TEXT])
  })

  it.each([
    ['로그', renderInGame, banners],
    ['넓은 화면의 지도', renderWithMap, mapOverlays],
  ])(
    '%s: 권한 오류가 뜬 동안 거절이 오면 권한 오류만 남고 거절은 로그에 있다',
    async (_place, open, shown) => {
      const { socket } = await open()
      emit(socket, FORBIDDEN)

      emit(socket, REJECTED)

      expect(shown()).toEqual([FORBIDDEN_BANNER])
      expect(noticeTexts()).toEqual([FORBIDDEN_TEXT, REJECTED_TEXT])
    },
  )

  it('로그 위의 로그아웃 실패는 거절이 와도 혼자 남는다', async () => {
    const { socket, failLogout } = renderInGame()
    await failLogout()

    emit(socket, REJECTED)

    expect(banners()).toEqual([LOGOUT_BANNER])
    expect(noticeTexts()).toEqual([REJECTED_TEXT])
  })

  it('지도 위에서는 로그아웃 실패가 위, 거절의 안내가 아래다', async () => {
    const { socket, failLogout } = await renderWithMap()
    await failLogout()

    emit(socket, REJECTED)

    expect(mapOverlays()).toEqual([LOGOUT_BANNER, NOTICE_ON_MAP])
  })
})

describe('App 진입 전에 받은 거절의 탭', () => {
  const ENTRY_TEXT = '이름이 맞지 않습니다.'
  const ENTRY_REJECTED = { ...REJECTED, message: ENTRY_TEXT }
  const ENTERED = { type: 'session:entered', characterId: 'c1' }
  const RESUMED = { type: 'session:resumed', characterId: 'c1' }

  /** 탭을 눌러 그 탭에 보이는 `알림` 줄의 글을 읽는다. */
  async function noticesIn(user: ReturnType<typeof userEvent.setup>, tab: string) {
    const tabs = screen.getByRole('group', { name: '보기' })
    await user.click(within(tabs).getByRole('button', { name: tab }))
    return noticeTexts()
  }

  it('선택 화면의 거절은 들어간 뒤 전체 탭에만 있고 게임 중의 거절은 세 탭에 있다', async () => {
    const { user, socket } = renderAt(driveToSelecting)
    emit(socket, ENTRY_REJECTED)
    emit(socket, ENTERED)
    emit(socket, REJECTED)

    expect(await noticesIn(user, '전체')).toEqual([ENTRY_TEXT, REJECTED_TEXT])
    expect(await noticesIn(user, '전투')).toEqual([REJECTED_TEXT])
    expect(await noticesIn(user, '대화')).toEqual([REJECTED_TEXT])
  })

  it.each([
    ['다시 골라 들어가도', driveToSelecting, ENTERED],
    ['이어서 들어가도', hello, RESUMED],
  ])(
    '재연결해 %s 앞의 게임 중 거절은 세 탭에, 진입 전 거절은 전체 탭에만 있다',
    async (_path, drive, enter) => {
      const { user, socket } = renderInGame()
      emit(socket, REJECTED)
      disconnect(socket)
      await user.click(screen.getByRole('button', { name: '재연결' }))
      drive(socket)
      emit(socket, ENTRY_REJECTED)
      emit(socket, enter)

      expect(await noticesIn(user, '전체')).toEqual([REJECTED_TEXT, ENTRY_TEXT])
      expect(await noticesIn(user, '전투')).toEqual([REJECTED_TEXT])
      expect(await noticesIn(user, '대화')).toEqual([REJECTED_TEXT])
    },
  )
})

describe('App 거절의 수명', () => {
  it('앞서 난 거절은 지도를 직접 열 때 지도 위에 뜨지 않는다', async () => {
    const { user, socket } = renderInGame()
    emit(socket, REJECTED)

    await user.click(mapButton())
    emit(socket, mapEvent())

    expect(mapOverlays()).toEqual([])
    expect(noticeTexts()).toEqual([REJECTED_TEXT])
  })

  it('지도를 연 채 난 거절은 남의 행동에는 남고 다음 성공에 사라진다', async () => {
    const { socket } = await renderWithMap()
    emit(socket, REJECTED)

    emit(socket, { type: 'chat:notice', notice: { kind: 'prestige', name: '가람' } })
    expect(mapOverlays()).toEqual([NOTICE_ON_MAP])

    emit(socket, { type: 'item:dropped', items: ['사과'], sacrificed: false, all: false })
    expect(mapOverlays()).toEqual([])
    expect(noticeTexts()).toContain(REJECTED_TEXT)
  })

  it.each([
    ['거절은 뜨지 않는다', REJECTED, [], []],
    ['일시 오류는 이을 때까지 보인다', FAILED, [FAILED_BANNER], []],
    ['권한 오류는 이은 뒤에도 보인다', FORBIDDEN, [FORBIDDEN_BANNER], [FORBIDDEN_BANNER]],
  ])('게임 중에 받고 끊겼다가 이을 때 %s', async (_name, error, negotiating, resumed) => {
    const { user, socket } = renderInGame()
    emit(socket, error)
    disconnect(socket)
    await user.click(screen.getByRole('button', { name: '재연결' }))

    expect(banners()).toEqual(negotiating)
    hello(socket)
    expect(screen.getByText('연결 중…')).toBeInTheDocument()
    expect(banners()).toEqual(negotiating)

    emit(socket, { type: 'session:resumed', characterId: 'c1' })
    expect(banners()).toEqual(resumed)
    expect(noticeTexts()).toEqual([error.message])
  })
})
