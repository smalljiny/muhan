import { expect, test, type Locator, type Page } from '@playwright/test'
import type { ServerEvent } from 'shared/protocol'

import { makeRoom, roomEvent } from '../src/test/roomFixtures.testutil'
import { makeStats, statsEvent } from '../src/test/statsFixtures.testutil'
import { serveGame } from './fakeGameServer'
import { saveTextSize } from './screenFit'

// 처음 들어온 사람의 안내 e2e — jsdom에는 레이아웃이 없어 단위 테스트가 볼 수 없는 스크롤 자리와 넘침, 그리고 새로 고친
// 뒤를 본다. 게임 소켓을 가짜 서버로 바꿔 compose 스택과 dev 로그인이 없어도 된다.

// 설정은 안내를 닫은 상태로 시작한다. 여기서는 처음 온 브라우저로 되돌린다.
test.use({ storageState: { cookies: [], origins: [] } })

const DESKTOP = { width: 1440, height: 900 }
const PHONE = { width: 390, height: 844 }
/** 브라우저의 주소줄까지 보이는 휴대폰. */
const SHORT_PHONE = { width: 390, height: 664 }
const SMALL_PHONE = { width: 320, height: 568 }
const NARROW_PHONE = { width: 320, height: 640 }
const MIN_TOUCH_HEIGHT = 44

/** 110자쯤의 흔한 방 설명. */
const DESCRIPTION =
  '무한대전의 한가운데에 있는 넓은 광장이다. 사방으로 길이 뻗어 있고, 광장 가운데에는 오래된 나무 한 그루가 서 있다. ' +
  '나무 아래에는 길을 떠나려는 사람들이 모여 이야기를 나누고, 북쪽으로는 성으로 가는 큰길이 보인다.'

const said = (text: string): ServerEvent => ({
  type: 'chat:said',
  channel: 'say',
  speakerCharacterId: 'c2',
  speakerName: '가람',
  text,
})

const gameLog = (page: Page) => page.getByRole('log', { name: '기록' })
const steps = (page: Page) => page.getByRole('region', { name: '처음 오셨나요?' })
const dismissButton = (page: Page) => page.getByRole('button', { name: '다시 보지 않기' })
const line = (page: Page, text: string) => gameLog(page).getByText(text)

/** 게임에 들어가 지난 말 count줄까지 받은 화면. */
async function enter(page: Page, viewport: { width: number; height: number }, count: number) {
  const { send } = await serveGame(page, [
    { type: 'session:entered', characterId: 'c1' },
    roomEvent(makeRoom({ longDesc: DESCRIPTION })),
    statsEvent(makeStats({ gold: 50 })),
    ...Array.from({ length: count }, (_, index) => said(`지난 말 ${index}번`)),
  ])
  await page.setViewportSize(viewport)
  await page.goto('/')
  // 안내는 방이 오기 전에도 보인다. 방과 능력치까지 그린 뒤에 잰다.
  await expect(line(page, DESCRIPTION)).toBeVisible()
  await expect(page.getByText('20/30').filter({ visible: true }).first()).toBeVisible()
  if (count > 0) {
    await expect(line(page, `지난 말 ${count - 1}번`)).toBeInViewport({ ratio: 1 })
  }
  await page.evaluate(() => document.fonts.ready)
  return { send }
}

/** 위에서 top의 자리로 옮기고, 클라이언트가 그 scroll 이벤트를 처리할 때까지 기다린다. */
async function scrollTo(page: Page, top: number): Promise<void> {
  await gameLog(page).evaluate(async (el, to) => {
    el.scrollTop = to
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve(undefined))),
    )
  }, top)
}

const distanceToBottom = (page: Page) =>
  gameLog(page).evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight)

/** 스크롤 칸의 위쪽 끝에서 target의 위쪽 끝까지. 음수면 위가 가려졌다. */
async function offsetInLog(page: Page, target: Locator): Promise<number> {
  const log = await gameLog(page).boundingBox()
  const box = await target.boundingBox()
  if (log === null || box === null) throw new Error('로그나 대상이 보이지 않는다')
  return box.y - log.y
}

/** 안내의 위와 아래가 스크롤 칸의 안쪽으로 얼마나 들어와 있는지. 음수면 그만큼 가려졌다. */
async function insets(page: Page) {
  const log = await gameLog(page).boundingBox()
  const box = await steps(page).boundingBox()
  if (log === null || box === null) throw new Error('로그나 안내가 보이지 않는다')
  return { top: box.y - log.y, bottom: log.y + log.height - box.y - box.height }
}

for (const viewport of [SHORT_PHONE, PHONE, DESKTOP]) {
  test(`${viewport.width}×${viewport.height}: 막 들어온 화면에서 안내가 다 보인다`, async ({
    page,
  }) => {
    await enter(page, viewport, 0)

    const { top, bottom } = await insets(page)
    expect(top).toBeGreaterThanOrEqual(0)
    expect(bottom).toBeGreaterThanOrEqual(0)
  })
}

test('320×568: 로그가 낮아도 막 들어온 화면에 안내의 아래쪽 끝이 보인다', async ({ page }) => {
  await enter(page, SMALL_PHONE, 0)

  await expect(steps(page).getByText('명령을 모두 봅니다')).toBeInViewport({ ratio: 1 })
  expect((await insets(page)).bottom).toBeGreaterThanOrEqual(0)
})

test('닫으면 사라지고 새로 고친 뒤에도 나오지 않는다', async ({ page }) => {
  await enter(page, DESKTOP, 3)
  await expect(steps(page)).toBeInViewport({ ratio: 1 })

  await dismissButton(page).click()
  await expect(steps(page)).toHaveCount(0)
  await expect(gameLog(page)).toBeFocused()

  await page.reload()
  await expect(line(page, '지난 말 2번')).toBeVisible()
  await expect(steps(page)).toHaveCount(0)
})

test('바닥을 따라가다 닫으면 바닥에 남고 계속 따라간다', async ({ page }) => {
  // 안내가 빠진 뒤에도 넘쳐야 바닥에 남았는지 가릴 수 있다. 이때 안내는 위로 밀려나 있어, 초점을 둔 버튼을 키보드로 누른다.
  const { send } = await enter(page, DESKTOP, 80)
  await dismissButton(page).evaluate((el) => el.focus({ preventScroll: true }))
  expect(await distanceToBottom(page)).toBeLessThanOrEqual(1)

  await page.keyboard.press('Enter')

  await expect(steps(page)).toHaveCount(0)
  await expect(gameLog(page)).toBeFocused()
  expect(await gameLog(page).evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
  expect(await distanceToBottom(page)).toBeLessThanOrEqual(1)
  send(said('따라온 말'))
  await expect(line(page, '따라온 말')).toBeInViewport({ ratio: 1 })
})

test('올려 읽다가 위쪽이 가려진 안내를 닫으면 있던 자리가 맨 위에 온다', async ({ page }) => {
  await enter(page, DESKTOP, 80)
  await scrollTo(page, 0)
  await scrollTo(page, (await offsetInLog(page, steps(page))) + 20)
  expect(await offsetInLog(page, steps(page))).toBeCloseTo(-20, 0)
  await expect(dismissButton(page)).toBeInViewport()

  await dismissButton(page).click()

  await expect(steps(page)).toHaveCount(0)
  // 안내의 바로 뒤에 있던 첫 줄이 그 자리로 온다.
  const next = gameLog(page).getByRole('listitem').nth(1)
  await expect(next).toContainText('지난 말 0번')
  expect(Math.abs(await offsetInLog(page, next))).toBeLessThanOrEqual(1)
})

test('올려 읽다가 위쪽이 보이는 안내를 닫으면 움직이지 않는다', async ({ page }) => {
  await enter(page, DESKTOP, 80)
  await scrollTo(page, 30)
  expect(await offsetInLog(page, steps(page))).toBeGreaterThan(0)

  await dismissButton(page).click()

  await expect(steps(page)).toHaveCount(0)
  expect(await gameLog(page).evaluate((el) => el.scrollTop)).toBe(30)
})

/** 화면, 로그, 안내 가운데 가로로 넘친 것. */
const sidewaysOverflows = (page: Page) =>
  steps(page).evaluate((box) =>
    [document.documentElement, box.closest('[role="log"]'), box, ...box.querySelectorAll('*')]
      .filter((el) => el !== null)
      // 줄 안의 글(code)은 clientWidth가 0이라 상자가 있는 것만 잰다.
      .filter((el) => el.clientWidth > 0 && el.scrollWidth > el.clientWidth)
      .map((el) => el.tagName),
  )

test('폭 320px: 가로로 넘치지 않고 입력줄을 가리지 않는다', async ({ page }) => {
  await enter(page, NARROW_PHONE, 80)
  await scrollTo(page, 0)
  await expect(steps(page)).toBeVisible()

  expect(await sidewaysOverflows(page)).toEqual([])

  const input = page.getByLabel('명령', { exact: true })
  await expect(input).toBeInViewport({ ratio: 1 })
  const covered = await input.evaluate((el) => {
    const { left, top, width, height } = el.getBoundingClientRect()
    return document.elementFromPoint(left + width / 2, top + height / 2) !== el
  })
  expect(covered).toBe(false)

  await dismissButton(page).scrollIntoViewIfNeeded()
  const button = await dismissButton(page).boundingBox()
  expect(button?.height).toBeGreaterThanOrEqual(MIN_TOUCH_HEIGHT)
})

test('폭 320px의 `더 크게`: 가로로 넘치지 않고 닫는 버튼이 잘리지 않는다', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('muhan:textSize:v1', 'larger'))
  await enter(page, NARROW_PHONE, 0)
  await expect(dismissButton(page)).toHaveCSS('font-size', '20px')

  expect(await sidewaysOverflows(page)).toEqual([])

  await dismissButton(page).scrollIntoViewIfNeeded()
  await expect(dismissButton(page)).toBeInViewport({ ratio: 1 })
  const button = await dismissButton(page).boundingBox()
  const box = await steps(page).boundingBox()
  const title = await steps(page).getByRole('heading').boundingBox()
  if (button === null || box === null || title === null) throw new Error('안내가 보이지 않는다')
  expect(button.height).toBeGreaterThanOrEqual(MIN_TOUCH_HEIGHT)
  // 버튼은 상자의 안에 있고 제목을 가리지 않는다.
  expect(button.x).toBeGreaterThanOrEqual(box.x)
  expect(button.x + button.width).toBeLessThanOrEqual(box.x + box.width)
  expect(button.y).toBeGreaterThanOrEqual(box.y)
  const besideTitle = button.x >= title.x + title.width
  expect(besideTitle || button.y >= title.y + title.height).toBe(true)

  await dismissButton(page).click()
  await expect(steps(page)).toHaveCount(0)
})

test.describe('터치 배치', () => {
  test.use({ hasTouch: true })

  /** 터치 글의 마지막 줄. 재기 전에 터치 글로 그려졌는지도 이것으로 본다. */
  const lastEffect = (page: Page) => steps(page).getByText('지도, 소지품, 도움말을 엽니다')

  test('390×664: 막 들어온 화면에서 안내가 다 보인다', async ({ page }) => {
    await enter(page, SHORT_PHONE, 0)
    await expect(lastEffect(page)).toBeVisible()

    const { top, bottom } = await insets(page)
    expect(top).toBeGreaterThanOrEqual(0)
    expect(bottom).toBeGreaterThanOrEqual(0)
  })

  test('320×568: 로그가 낮아도 막 들어온 화면에 안내의 아래쪽 끝이 보인다', async ({ page }) => {
    await enter(page, SMALL_PHONE, 0)
    await expect(lastEffect(page)).toBeVisible()

    await expect(lastEffect(page)).toBeInViewport({ ratio: 1 })
    expect((await insets(page)).bottom).toBeGreaterThanOrEqual(0)
  })

  test('폭 320px의 `더 크게`: 가로로 넘치지 않는다', async ({ page }) => {
    await saveTextSize(page, 'larger')
    await enter(page, NARROW_PHONE, 0)
    await expect(dismissButton(page)).toHaveCSS('font-size', '20px')
    await expect(lastEffect(page)).toBeVisible()

    expect(await sidewaysOverflows(page)).toEqual([])
  })
})
