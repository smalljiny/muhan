import { expect, test, type Page } from '@playwright/test'
import type { ServerEvent } from 'shared/protocol'

import { makeRoom, roomEvent } from '../src/test/roomFixtures.testutil'
import { makeStats, statsEvent } from '../src/test/statsFixtures.testutil'
import { serveGame } from './fakeGameServer'

// 처음 들어온 사람의 안내 e2e — jsdom에는 레이아웃이 없어 단위 테스트가 볼 수 없는 스크롤 자리와 넘침, 그리고 새로 고친
// 뒤를 본다. 게임 소켓을 가짜 서버로 바꿔 compose 스택과 dev 로그인이 없어도 된다.

// 설정은 안내를 닫은 상태로 시작한다. 여기서는 처음 온 브라우저로 되돌린다.
test.use({ storageState: { cookies: [], origins: [] } })

const DESKTOP = { width: 1440, height: 900 }
const NARROW_PHONE = { width: 320, height: 640 }
const MIN_TOUCH_HEIGHT = 44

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
    roomEvent(makeRoom()),
    statsEvent(makeStats({ gold: 50 })),
    ...Array.from({ length: count }, (_, index) => said(`지난 말 ${index}번`)),
  ])
  await page.setViewportSize(viewport)
  await page.goto('/')
  await expect(line(page, `지난 말 ${count - 1}번`)).toBeInViewport({ ratio: 1 })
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

/** 스크롤 칸의 위쪽 끝에서 안내의 위쪽 끝까지. 음수면 안내의 위가 가려졌다. */
async function stepsOffset(page: Page): Promise<number> {
  const log = await gameLog(page).boundingBox()
  const box = await steps(page).boundingBox()
  if (log === null || box === null) throw new Error('로그나 안내가 보이지 않는다')
  return box.y - log.y
}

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

test('올려 읽다가 일부만 보이는 안내를 닫으면 로그의 첫 줄이 맨 위에 온다', async ({ page }) => {
  await enter(page, DESKTOP, 80)
  await scrollTo(page, 100)
  expect(await stepsOffset(page)).toBeLessThan(0)
  await expect(dismissButton(page)).toBeInViewport({ ratio: 1 })

  await dismissButton(page).click()

  await expect(steps(page)).toHaveCount(0)
  await expect(gameLog(page).getByRole('listitem').first()).toBeInViewport({ ratio: 1 })
  expect(await gameLog(page).evaluate((el) => el.scrollTop)).toBe(0)
})

test('폭 320px: 가로로 넘치지 않고 입력줄을 가리지 않는다', async ({ page }) => {
  await enter(page, NARROW_PHONE, 80)
  await scrollTo(page, 0)
  await expect(steps(page)).toBeVisible()

  const overflows = await steps(page).evaluate((box) =>
    [document.documentElement, box.closest('[role="log"]'), box, ...box.querySelectorAll('*')]
      .filter((el) => el !== null)
      // 줄 안의 글(code)은 clientWidth가 0이라 상자가 있는 것만 잰다.
      .filter((el) => el.clientWidth > 0 && el.scrollWidth > el.clientWidth)
      .map((el) => el.tagName),
  )
  expect(overflows).toEqual([])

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
