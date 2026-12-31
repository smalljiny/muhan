import { expect, test, type Page } from '@playwright/test'
import type { ServerEvent } from 'shared/protocol'

import { makeRoom, roomEvent } from '../src/test/roomFixtures.testutil'
import { makeStats, statsEvent } from '../src/test/statsFixtures.testutil'
import { serveGame } from './fakeGameServer'

// 새 글 버튼의 배치와 스크롤 e2e — jsdom에는 레이아웃이 없어 단위 테스트가 볼 수 없는 것을 본다.
// 게임 소켓을 가짜 서버로 바꿔 compose 스택과 dev 로그인이 없어도 된다.

const DESKTOP = { width: 1440, height: 900 }
const PHONE = { width: 390, height: 844 }
const NARROW_PHONE = { width: 320, height: 640 }
const MIN_TOUCH_HEIGHT = 44
/** 처음 있는 줄의 수. 가장 큰 화면에서도 로그가 넘친다. */
const INITIAL = 80

const said = (text: string): ServerEvent => ({
  type: 'chat:said',
  channel: 'say',
  speakerCharacterId: 'c2',
  speakerName: '가람',
  text,
})
const ENTRY: readonly ServerEvent[] = [
  { type: 'session:entered', characterId: 'c1' },
  roomEvent(makeRoom()),
  statsEvent(makeStats({ gold: 50 })),
  ...Array.from({ length: INITIAL }, (_, index) => said(`지난 말 ${index}번`)),
]

const gameLog = (page: Page) => page.getByRole('log', { name: '기록' })
const tabs = (page: Page) => page.getByRole('group', { name: '보기' })
const newLines = (page: Page) => page.getByRole('button', { name: /맨 아래로$/ })
const line = (page: Page, text: string) => gameLog(page).getByText(text)

/** 게임에 들어가 지난 줄까지 받고 바닥에 있는 화면. */
async function enter(page: Page, viewport: { width: number; height: number }) {
  const { send } = await serveGame(page, ENTRY)
  await page.setViewportSize(viewport)
  await page.goto('/')
  await expect(line(page, `지난 말 ${INITIAL - 1}번`)).toBeInViewport({ ratio: 1 })
  await page.evaluate(() => document.fonts.ready)
  return { send }
}

/** 바닥에서 300px 위로 올리고, 클라이언트가 그 scroll 이벤트를 처리할 때까지 기다린다. */
async function scrollUp(page: Page): Promise<number> {
  return gameLog(page).evaluate(async (el) => {
    el.scrollTop -= 300
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve(undefined))),
    )
    return el.scrollTop
  })
}

const scrollTop = (page: Page) => gameLog(page).evaluate((el) => el.scrollTop)

/** 탭 줄과 스크롤 칸의 자리와 높이. */
function frameOf(page: Page) {
  return gameLog(page).evaluate((log) => {
    const boxOf = (el: Element | null | undefined) => {
      if (!el) throw new Error('탭 줄이 없다')
      const { top, height } = el.getBoundingClientRect()
      return { top, height }
    }
    return { bar: boxOf(log.parentElement?.previousElementSibling), log: boxOf(log) }
  })
}

/** 버튼 글의 줄 수. */
function lineCountOf(page: Page): Promise<number> {
  return newLines(page).evaluate((el) => {
    const range = document.createRange()
    range.selectNodeContents(el)
    return new Set([...range.getClientRects()].map(({ top }) => Math.round(top))).size
  })
}

for (const [name, viewport] of [
  ['1440px', DESKTOP],
  ['390px', PHONE],
  ['320px', NARROW_PHONE],
] as const) {
  test(`폭 ${name}: 버튼이 생겨도 자리와 높이가 그대로이고 탭과 겹치거나 넘치지 않는다`, async ({
    page,
  }) => {
    const { send } = await enter(page, viewport)
    await scrollUp(page)
    await expect(newLines(page)).toHaveCount(0)
    const before = await frameOf(page)

    const expectPlaced = async () => {
      expect(await frameOf(page)).toEqual(before)
      const button = await newLines(page).boundingBox()
      const group = await tabs(page).boundingBox()
      if (button === null || group === null) throw new Error('버튼이나 탭이 보이지 않는다')
      expect(button.x).toBeGreaterThanOrEqual(group.x + group.width)
      expect(button.x + button.width).toBeLessThanOrEqual(viewport.width)
      expect(button.y).toBeGreaterThanOrEqual(before.bar.top)
      expect(button.y + button.height).toBeLessThanOrEqual(before.bar.top + before.bar.height)
      if (viewport !== DESKTOP) expect(button.height).toBeGreaterThanOrEqual(MIN_TOUCH_HEIGHT)
      const overflow = await newLines(page).evaluate((el) => [
        el.scrollWidth - el.clientWidth,
        el.scrollHeight - el.clientHeight,
        document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ])
      expect(overflow).toEqual([0, 0, 0])
    }

    send(said('새 말 1번'))
    await expect(newLines(page)).toHaveText('새 글 1개 · 맨 아래로')
    await expectPlaced()

    for (let index = 2; index <= 99; index += 1) send(said(`새 말 ${index}번`))
    await expect(newLines(page)).toHaveText('새 글 99개 · 맨 아래로')
    await expectPlaced()

    send(said('새 말 100번'))
    await expect(newLines(page)).toHaveText('새 글 99+ · 맨 아래로')
    if (viewport === NARROW_PHONE) expect(await lineCountOf(page)).toBe(2)
    await expectPlaced()
  })
}

test('올려 읽는 중에 줄이 와도 자리가 그대로이고, 누르면 마지막 줄로 가서 따라간다', async ({
  page,
}) => {
  const { send } = await enter(page, PHONE)
  const top = await scrollUp(page)

  for (const index of [1, 2, 3]) send(said(`새 말 ${index}번`))
  await expect(newLines(page)).toHaveText('새 글 3개 · 맨 아래로')
  expect(await scrollTop(page)).toBe(top)
  await expect(line(page, '새 말 3번')).not.toBeInViewport()

  await newLines(page).click()
  await expect(line(page, '새 말 3번')).toBeInViewport({ ratio: 1 })
  await expect(newLines(page)).toHaveCount(0)

  send(said('따라온 말'))
  await expect(line(page, '따라온 말')).toBeInViewport({ ratio: 1 })
  await expect(newLines(page)).toHaveCount(0)
})

test('바닥까지 스스로 내리면 버튼이 사라지고 다시 따라간다', async ({ page }) => {
  const { send } = await enter(page, DESKTOP)
  await scrollUp(page)
  send(said('새 말'))
  await expect(newLines(page)).toBeVisible()

  await gameLog(page).hover()
  await page.mouse.wheel(0, 2000)
  await expect(newLines(page)).toHaveCount(0)

  send(said('따라온 말'))
  await expect(line(page, '따라온 말')).toBeInViewport({ ratio: 1 })
})

test('키보드로 누르면 초점이 로그로 가고 자리는 바닥이다', async ({ page }) => {
  const { send } = await enter(page, DESKTOP)
  await scrollUp(page)
  send(said('새 말'))
  await newLines(page).focus()

  await page.keyboard.press('Enter')

  await expect(gameLog(page)).toBeFocused()
  await expect(newLines(page)).toHaveCount(0)
  await expect(line(page, '새 말')).toBeInViewport({ ratio: 1 })
})
