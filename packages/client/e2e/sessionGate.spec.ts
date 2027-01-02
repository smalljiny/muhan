import { expect, test, type Locator, type Page } from '@playwright/test'
import type { AuthSessionResponse, ServerEvent } from 'shared/protocol'

import { makeRoom, roomEvent } from '../src/test/roomFixtures.testutil'
import { makeStats, statsEvent } from '../src/test/statsFixtures.testutil'
import { brokenText } from './brokenText'
import { serveGame } from './fakeGameServer'
import { openSettings } from './screenFit'

// 로그인 여부를 먼저 묻는 화면과 로그아웃 e2e — 게임 소켓과 세션 요청을 모두 가짜로 두어 compose 스택이 없어도 된다.

const DESKTOP = { width: 1440, height: 900 }
const PHONE = { width: 360, height: 640 }
const NARROW_PHONE = { width: 320, height: 640 }
const MIN_TOUCH_HEIGHT = 44
const LOGOUT_FAILED = '로그아웃하지 못했습니다. 다시 시도해 주세요.'

const HERO = { characterId: 'c1', name: '제갈공명이', class: 1, race: 1, level: 127 }
const SELECTING: readonly ServerEvent[] = [
  { type: 'session:characterList', characters: [HERO] },
]
const ENTERED: readonly ServerEvent[] = [
  { type: 'session:entered', characterId: 'c1' },
  roomEvent(makeRoom({ exits: ['동', '북', '휴게실'] })),
  statsEvent(makeStats({ gold: 50 })),
]
const PAST_TEXT = '앞 사람이 들은 말'
const PAST: ServerEvent = {
  type: 'chat:said',
  channel: 'say',
  speakerCharacterId: 'c2',
  speakerName: '가람',
  text: PAST_TEXT,
}
const STICKY: ServerEvent = { type: 'error', code: 'forbidden', message: '할 수 없는 일입니다.' }

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const gameLog = (page: Page) => page.getByRole('log', { name: '기록' })
const status = (page: Page) => page.getByRole('status', { name: '연결 상태' })

/** 쿠키 대신 로그인했는지를 기억하는 가짜 세션 서버. 새로 고쳐도 남는다. */
async function serveSession(
  page: Page,
  {
    authenticated,
    login = { kind: 'dev' },
  }: { authenticated: boolean; login?: AuthSessionResponse['login'] },
) {
  const state = { authenticated, logoutStatus: 204 }
  await page.route('**/auth/session', async (route) => {
    if (route.request().method() !== 'DELETE') {
      await route.fulfill({ json: { authenticated: state.authenticated, login } })
      return
    }
    if (state.logoutStatus === 204) state.authenticated = false
    await route.fulfill({ status: state.logoutStatus })
  })
  await page.route('**/dev/login', async (route) => {
    state.authenticated = true
    await route.fulfill({ json: { ok: true } })
  })
  return state
}

/** 화면과 그 안의 모든 칸 가운데 가로로 넘친 것. */
const sidewaysOverflows = (page: Page) =>
  page.evaluate(() =>
    [document.documentElement, ...document.querySelectorAll('#app > *, header, main')]
      .filter((el) => el.scrollWidth > el.clientWidth)
      .map((el) => el.tagName),
  )

/** 가로로 넘치거나 잘린 글자가 없다. */
async function expectNothingBroken(page: Page): Promise<void> {
  expect(await sidewaysOverflows(page)).toEqual([])
  expect(await brokenText(page.locator('body'))).toEqual([])
}

/** 진입한 뒤 좁은 화면의 `로그아웃`. `설정` 패널을 열고 끝까지 스크롤한다. */
async function openLogout(page: Page): Promise<void> {
  await openSettings(page)
  await button(page, '로그아웃').scrollIntoViewIfNeeded()
}

/** 화면 안에 다 들어 있고 다른 것에 덮이지 않으며 손가락으로 누를 만큼 높다. */
async function expectPressable(page: Page, name: string): Promise<void> {
  await expect(button(page, name)).toBeInViewport({ ratio: 1 })
  await button(page, name).click({ trial: true })
  const box = await button(page, name).boundingBox()
  expect(box?.height).toBeGreaterThanOrEqual(MIN_TOUCH_HEIGHT)
}

/** 아래에 놓인 것이 위의 것을 덮은 높이. */
async function overlapOf(above: Locator, below: Locator): Promise<number> {
  const [first, second] = [await above.boundingBox(), await below.boundingBox()]
  if (first === null || second === null) throw new Error('보이지 않는 요소다')
  return first.y + first.height - second.y
}

for (const [name, viewport] of [
  ['넓은 화면', DESKTOP],
  ['너비 360px', PHONE],
] as const) {
  test(`${name}: 개발용 로그인, 입장, 새로고침, 로그아웃, 로그인 화면이 이어진다`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport)
    const { send, opened } = await serveGame(page, SELECTING)
    await serveSession(page, { authenticated: false })
    await page.goto('/')

    await expect(button(page, '개발용으로 들어가기')).toBeVisible()
    await expect(status(page)).toHaveCount(0)
    expect(opened()).toBe(0)
    await button(page, '개발용으로 들어가기').click()

    await expect(page.getByText(HERO.name)).toBeVisible()
    expect(opened()).toBeGreaterThan(0)
    await expect(button(page, '로그아웃')).toBeVisible()
    for (const event of [...ENTERED, PAST]) send(event)
    await expect(gameLog(page)).toContainText(PAST_TEXT)

    await page.reload()
    await expect(page.getByText(HERO.name)).toBeVisible()
    for (const event of [...ENTERED, PAST]) send(event)
    await expect(gameLog(page)).toBeVisible()

    if (viewport === PHONE) await openLogout(page)
    await button(page, '로그아웃').click()
    await expect(button(page, '개발용으로 들어가기')).toBeVisible()
    await expect(gameLog(page)).toHaveCount(0)

    // 새로 고쳐도 로그아웃한 채다.
    await page.reload()
    await expect(button(page, '개발용으로 들어가기')).toBeVisible()

    // 같은 탭에서 다시 들어오면 앞 사람의 로그가 없다.
    await button(page, '개발용으로 들어가기').click()
    await expect(page.getByText(HERO.name)).toBeVisible()
    for (const event of ENTERED) send(event)
    await expect(gameLog(page)).toBeVisible()
    await expect(gameLog(page)).not.toContainText(PAST_TEXT)
  })
}

for (const [name, viewport, size] of [
  ['360px, 보통', PHONE, 'normal'],
  ['360px, 더 크게', PHONE, 'larger'],
  ['320px, 더 크게', NARROW_PHONE, 'larger'],
] as const) {
  test.describe(name, () => {
    test.beforeEach(async ({ page }) => {
      await page.addInitScript((value) => localStorage.setItem('muhan:textSize:v1', value), size)
      await page.setViewportSize(viewport)
    })

    test('로그인 화면과 묻지 못한 화면이 넘치지 않는다', async ({ page }) => {
      for (const [login, label] of [
        [{ kind: 'dev' }, '개발용으로 들어가기'],
        [
          { kind: 'google', apiKey: 'key', authDomain: 'login.example.test', projectId: 'test' },
          '구글로 로그인',
        ],
      ] as const) {
        await serveSession(page, { authenticated: false, login })
        await page.goto('/')
        await expect(button(page, label)).toBeInViewport({ ratio: 1 })
        await expectNothingBroken(page)
      }

      await page.route('**/auth/session', (route) => route.fulfill({ status: 500 }))
      await page.reload()
      await expect(page.getByText('서버에 연결하지 못했습니다.')).toBeInViewport({ ratio: 1 })
      await expectPressable(page, '다시 시도')
      await expectNothingBroken(page)
    })

    test('캐릭터 선택과 게임에서 로그아웃이 넘치지 않고 눌린다', async ({ page }) => {
      const { send } = await serveGame(page, SELECTING)
      await page.goto('/')
      await expect(page.getByText(HERO.name)).toBeVisible()
      await page.evaluate(() => document.fonts.ready)
      await expectPressable(page, '로그아웃')
      await expectNothingBroken(page)

      for (const event of ENTERED) send(event)
      await expect(gameLog(page)).toBeVisible()
      const panel = await openSettings(page)
      // 연 패널의 뒤에 있는 글이나, 스크롤해도 남는 `닫기`와 겹친 것은 세지 않게 스크롤하기 전의 패널만 본다.
      expect(await brokenText(panel)).toEqual([])
      await button(page, '로그아웃').scrollIntoViewIfNeeded()
      await expectPressable(page, '로그아웃')
      expect(await brokenText(button(page, '로그아웃'))).toEqual([])
      expect(await sidewaysOverflows(page)).toEqual([])
      expect(await panel.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
      await page.keyboard.press('Escape')
      await expect(panel).toBeHidden()
      await expect(page.getByRole('textbox', { name: '명령' })).toBeInViewport({ ratio: 1 })
      await expectNothingBroken(page)
    })

    test('끊긴 접속 화면에서 연결 아이콘과 로그아웃이 함께 눌린다', async ({ page }) => {
      await serveSession(page, { authenticated: true })
      await page.routeWebSocket('**/game', (socket) => socket.close())
      await page.goto('/')
      await expectPressable(page, '끊김, 눌러서 다시 연결')
      await expectPressable(page, '로그아웃')
      await expectNothingBroken(page)
    })

    test('로그아웃하지 못한 문구가 닫지 않은 오류와 겹치지 않고 함께 보인다', async ({ page }) => {
      const { send } = await serveGame(page, ENTERED)
      const session = await serveSession(page, { authenticated: true })
      session.logoutStatus = 500
      await page.goto('/')
      await expect(gameLog(page)).toBeVisible()
      send(STICKY)
      await openLogout(page)
      await button(page, '로그아웃').click()

      const alerts = page.getByRole('alert')
      await expect(alerts).toHaveCount(2)
      await expect(page.getByText(LOGOUT_FAILED)).toBeInViewport({ ratio: 1 })
      await expect(alerts.nth(1)).toContainText('할 수 없는 일입니다.')
      await expect(alerts.nth(1)).toBeInViewport({ ratio: 1 })
      await expect(gameLog(page)).toBeVisible()
      expect(await overlapOf(alerts.nth(0), alerts.nth(1))).toBeLessThanOrEqual(0.5)

      // 화면 키보드가 올라온 높이에서 글을 쓰면 로그의 칸이 한 줄 남짓이라 두 배너가 나눠 쓴다.
      await page.setViewportSize({ width: viewport.width, height: 450 })
      send({ type: 'mail:composing', recipient: '나래' })
      await expect(page.getByRole('textbox', { name: '내용' })).toBeVisible()
      expect(await overlapOf(alerts.nth(0), alerts.nth(1))).toBeLessThanOrEqual(0.5)
      expect(await sidewaysOverflows(page)).toEqual([])
      for (const left of [1, 0]) {
        await alerts.first().getByRole('button', { name: '닫기' }).click()
        await expect(alerts).toHaveCount(left)
      }
    })
  })
}
