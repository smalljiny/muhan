import { expect, test, type Page } from '@playwright/test'
import type { CharacterSummary, ServerEvent } from 'shared/protocol'

import { makeRoom, roomEvent } from '../src/test/roomFixtures.testutil'
import { makeStats, statsEvent } from '../src/test/statsFixtures.testutil'
import { brokenText } from './brokenText'
import { serveGame } from './fakeGameServer'
import { rectOf, saveTextSize } from './screenFit'

// 좁은 화면의 연결 아이콘 e2e — jsdom에는 레이아웃과 실제 포인터가 없어, 누르는 자리와 안내 칸의 자리, 마우스와 손가락으로
// 오래 누르는 것을 여기서 본다. 게임 소켓은 가짜 서버이고, 누르는 1초는 page.clock으로 넘긴다.

const PHONE = { width: 390, height: 844 }
const NARROW_PHONE = { width: 320, height: 640 }
const MIN_TOUCH_SIZE = 44

const CONNECTED = '연결됨, 길게 눌러 끊기'
const CONNECTING = '연결 중, 길게 눌러 끊기'
const DISCONNECTED = '끊김, 눌러서 다시 연결'
const HINT = '길게 누르면 끊깁니다'
/** 게임에 들어가기 전에는 `연결 중`이다. */
const CONNECTING_HINT = `연결하는 중입니다. ${HINT}`

const HERO: CharacterSummary = { characterId: 'c1', name: '가람', class: 4, race: 5, level: 72 }
const SELECTING: ServerEvent = { type: 'session:characterList', characters: [HERO] }
const ENTRY: readonly ServerEvent[] = [
  { type: 'session:entered', characterId: 'c1' },
  roomEvent(makeRoom({ exits: ['동', '북', '휴게실'] })),
  statsEvent(makeStats({ gold: 50 })),
]
const ERROR: ServerEvent = {
  type: 'error',
  code: 'internal',
  message: '그 사람의 우편함이 가득 찼습니다.',
}

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
/** 상태에 따라 이름이 바뀌는 아이콘 버튼. */
const plug = (page: Page) => page.getByRole('button', { name: /^(연결됨|연결 중|끊김), / })
const cutButton = (page: Page) => button(page, '끊기')
const ring = (page: Page) => page.locator('[data-hold-ring]')
const status = (page: Page) => page.getByRole('status', { name: '연결 상태' })
const gameLog = (page: Page) => page.getByRole('log', { name: '기록' })
const tabs = (page: Page) => page.getByRole('group', { name: '보기' })

async function open(page: Page, events: readonly ServerEvent[], viewport = PHONE) {
  await page.clock.install()
  const server = await serveGame(page, events)
  await page.setViewportSize(viewport)
  await page.goto('/')
  await expect(status(page)).toBeAttached()
  await page.evaluate(() => document.fonts.ready)
  return server
}

async function enter(page: Page, viewport = PHONE) {
  const server = await open(page, ENTRY, viewport)
  await expect(gameLog(page)).toBeVisible()
  await expect(status(page)).toHaveAttribute('data-status', 'ready')
  return server
}

async function centerOfPlug(page: Page) {
  const { x, y, width, height } = await rectOf(plug(page))
  return { x: x + width / 2, y: y + height / 2 }
}

/** 마우스를 아이콘 위에서 누른 채로 둔다. */
async function holdMouse(page: Page): Promise<void> {
  const { x, y } = await centerOfPlug(page)
  await page.mouse.move(x, y)
  await page.mouse.down()
  await expect(ring(page)).toBeAttached()
}

test('세 상태의 모양이 서로 다르고 누르는 자리가 44px 이상이다', async ({ page }) => {
  const { send, close } = await open(page, [])

  const expectState = async (name: string, drawn: string) => {
    await expect(button(page, name)).toBeInViewport({ ratio: 1 })
    await expect(button(page, name).locator('svg')).toHaveAttribute('data-shape', drawn)
    const { width, height } = await rectOf(button(page, name))
    expect(width).toBeGreaterThanOrEqual(MIN_TOUCH_SIZE)
    expect(height).toBeGreaterThanOrEqual(MIN_TOUCH_SIZE)
  }
  await expectState(CONNECTING, 'plugging')
  for (const event of ENTRY) send(event)
  await expectState(CONNECTED, 'plugged')
  await close()
  await expectState(DISCONNECTED, 'unplugged')
})

test('마우스로 1초 누르면 끊기고, 떼어도 끊긴 채이고, 다시 누르면 한 번 연결한다', async ({
  page,
}) => {
  const { opened } = await enter(page)
  const before = opened()

  await holdMouse(page)
  await page.clock.runFor(1000)
  await expect(button(page, DISCONNECTED)).toBeVisible()
  await expect(ring(page)).toHaveCount(0)
  await page.mouse.up()
  await expect(button(page, DISCONNECTED)).toBeVisible()
  expect(opened()).toBe(before)

  await button(page, DISCONNECTED).click()
  await expect(button(page, CONNECTED)).toBeVisible()
  expect(opened()).toBe(before + 1)
})

test.describe('손가락', () => {
  test.use({ hasTouch: true })

  /** 아이콘의 가운데에서 아래로 moved만큼 떨어진 자리의 손가락. */
  async function fingerOn(page: Page) {
    const { x, y } = await centerOfPlug(page)
    const cdp = await page.context().newCDPSession(page)
    return (type: 'touchStart' | 'touchMove' | 'touchEnd', moved = 0) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [] : [{ x, y: y + moved }],
      })
  }

  test('1초 누르면 끊기고 떼어도 다시 연결하지 않는다', async ({ page }) => {
    const { opened } = await enter(page)
    const before = opened()
    const touch = await fingerOn(page)

    await touch('touchStart')
    await expect(ring(page)).toBeAttached()
    await page.clock.runFor(1000)
    await expect(button(page, DISCONNECTED)).toBeVisible()
    await touch('touchEnd')

    await expect(button(page, DISCONNECTED)).toBeVisible()
    expect(opened()).toBe(before)
  })

  test('누른 채 버튼 밖으로 나가면 끊기지 않는다', async ({ page }) => {
    await enter(page)
    const touch = await fingerOn(page)

    await touch('touchStart')
    await expect(ring(page)).toBeAttached()
    for (const moved of [20, 50, 90]) await touch('touchMove', moved)
    await expect(ring(page)).toHaveCount(0)
    await page.clock.runFor(2000)

    await expect(button(page, CONNECTED)).toBeVisible()
    await touch('touchEnd')
    await expect(cutButton(page)).toHaveCount(0)
  })

  test('끊긴 아이콘을 오래 누르다 벗어나면 그대로이고, 그 자리에서 떼면 한 번 연결한다', async ({
    page,
  }) => {
    const { opened, close } = await enter(page)
    await close()
    await expect(button(page, DISCONNECTED)).toBeVisible()
    const before = opened()
    const touch = await fingerOn(page)

    await touch('touchStart')
    await page.clock.runFor(1200)
    for (const moved of [20, 50, 90]) await touch('touchMove', moved)
    await touch('touchEnd')
    await expect(button(page, DISCONNECTED)).toBeVisible()
    expect(opened()).toBe(before)

    await touch('touchStart')
    await page.clock.runFor(1200)
    await touch('touchEnd')
    await expect(button(page, CONNECTED)).toBeVisible()
    expect(opened()).toBe(before + 1)
  })

  test('짧게 두드리면 안내 칸이 열리고 `끊기`를 두드리면 끊긴다', async ({ page }) => {
    await enter(page)

    await plug(page).tap()
    await expect(page.getByText(HINT)).toBeVisible()
    await cutButton(page).tap()

    await expect(button(page, DISCONNECTED)).toBeFocused()
    await expect(cutButton(page)).toHaveCount(0)
  })
})

/** 열린 안내 칸이 화면 안에 있고 글자가 온전하고 `끊기`를 누를 만하다. */
async function expectNoticeFits(page: Page, text: string): Promise<void> {
  const hint = page.getByText(text, { exact: true })
  await expect(hint).toBeVisible()
  const { width: screen } = NARROW_PHONE
  // 글의 부모가 테두리가 있는 안내 칸이다.
  for (const part of [hint.locator('..'), cutButton(page)]) {
    const { x, width } = await rectOf(part)
    expect(x).toBeGreaterThanOrEqual(0)
    expect(x + width).toBeLessThanOrEqual(screen)
  }
  const { width, height } = await rectOf(cutButton(page))
  expect(width).toBeGreaterThanOrEqual(MIN_TOUCH_SIZE)
  expect(height).toBeGreaterThanOrEqual(MIN_TOUCH_SIZE)
  const icon = await rectOf(plug(page))
  expect((await rectOf(hint)).y).toBeGreaterThanOrEqual(icon.y + icon.height)
  // 칸은 아래의 글 위에 겹치므로 칸 안만 본다.
  expect(await brokenText(hint.locator('..'))).toEqual([])
}

for (const [label, size] of [
  ['보통', 'normal'],
  ['더 크게', 'larger'],
] as const) {
  test(`320px, ${label}: 게임 화면의 안내 칸이 화면 안에 있다`, async ({ page }) => {
    await saveTextSize(page, size)
    await enter(page, NARROW_PHONE)

    await plug(page).click()

    await expectNoticeFits(page, HINT)
  })

  test(`320px, ${label}: 만들기 화면의 안내 칸이 화면 안에 있다`, async ({ page }) => {
    await saveTextSize(page, size)
    await open(page, [SELECTING], NARROW_PHONE)
    await button(page, '새 캐릭터 만들기').click()
    await expect(button(page, '돌아가기')).toBeVisible()
    await expect(button(page, '로그아웃')).toBeVisible()

    await plug(page).click()

    await expectNoticeFits(page, CONNECTING_HINT)
  })
}

test('320px, 더 크게: 연결 중의 안내 칸도 화면 안에 있다', async ({ page }) => {
  await saveTextSize(page, 'larger')
  await open(page, [], NARROW_PHONE)

  await button(page, CONNECTING).click()

  await expectNoticeFits(page, CONNECTING_HINT)
})

test('안내 칸은 화면을 밀지 않고, 오류 배너가 떠 있어도 `끊기`가 눌린다', async ({ page }) => {
  const { send } = await enter(page)
  send(ERROR)
  await expect(page.getByRole('alert')).toBeVisible()
  const places = async () => [await rectOf(gameLog(page)), await rectOf(tabs(page))]
  const before = await places()

  await plug(page).click()
  await expect(cutButton(page)).toBeVisible()
  expect(await places()).toEqual(before)

  await cutButton(page).click()
  await expect(button(page, DISCONNECTED)).toBeFocused()
})

test('안내 칸이 열린 채 탭을 누르면 칸이 닫히고 탭이 골라진다', async ({ page }) => {
  await enter(page)
  await plug(page).click()
  await expect(cutButton(page)).toBeVisible()

  const combat = tabs(page).getByRole('button', { name: '전투' })
  await combat.click()

  await expect(cutButton(page)).toHaveCount(0)
  await expect(combat).toHaveAttribute('aria-pressed', 'true')
})

for (const [label, reducedMotion, timing] of [
  ['움직임을 줄이면 네 단계로', 'reduce', 'steps(4)'],
  ['줄이지 않으면 이어서', 'no-preference', 'linear'],
] as const) {
  test(`고리는 ${label} 찬다`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion })
    await enter(page)

    await holdMouse(page)

    await expect(ring(page)).toHaveCSS('animation-timing-function', timing)
    await expect(ring(page)).toHaveCSS('animation-duration', '1s')
    await expect(ring(page)).not.toHaveCSS('animation-name', 'none')
  })
}
