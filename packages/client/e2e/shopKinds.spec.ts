import { expect, test, type Locator, type Page } from '@playwright/test'
import type { ServerEvent } from 'shared/protocol'

import { makeRoom, roomEvent } from '../src/test/roomFixtures.testutil'
import { brokenText } from './brokenText'
import { serveGame } from './fakeGameServer'
import { DESKTOP, MIN_TOUCH_HEIGHT, NARROW_PHONE, rectOf, saveTextSize } from './screenFit'

// 품목 표의 이름, 종류, 값의 배치 e2e — 칸이 맞는지, 넘치거나 겹치는지는 jsdom이 모른다. 게임 소켓을 가짜 서버로
// 바꿔 compose 스택과 dev 로그인이 없어도 된다.

/** 넓은 배치의 좁은 쪽. */
const NARROW_DESKTOP = { width: 1100, height: 800 }
const SCREENS = [
  ['1440px, 보통', DESKTOP, 'normal'],
  ['1440px, 크게', DESKTOP, 'large'],
  ['1440px, 더 크게', DESKTOP, 'larger'],
  ['1100px, 더 크게', NARROW_DESKTOP, 'larger'],
  ['320px, 보통', NARROW_PHONE, 'normal'],
  ['320px, 크게', NARROW_PHONE, 'large'],
  ['320px, 더 크게', NARROW_PHONE, 'larger'],
] as const

const LONG_NAME = '가'.repeat(80)
const BIG = 1_234_567_890
/** 종류가 있는 줄 둘 뒤에 없는 줄 둘이 온다. */
const SHOP: ServerEvent = {
  type: 'shop:list',
  items: [
    { name: LONG_NAME, price: BIG, kind: 'wand' },
    { name: '단검', price: 30, kind: 'thrust' },
    { name: '보석', price: BIG, kind: null },
    { name: '돌', price: 5, kind: null },
  ],
}
const TEXTS = [
  [LONG_NAME, '주문걸린 물건', '1,234,567,890냥'],
  ['단검', '검', '30냥'],
  ['보석', '1,234,567,890냥'],
  ['돌', '5냥'],
]

const gameLog = (page: Page) => page.getByRole('log', { name: '기록' })

/** 줄 안의 글마다 글자가 차지한 자리. 칸의 상자는 글자보다 넓을 수 있다. */
const lettersOf = (row: Locator) =>
  row.locator('span').evaluateAll((spans) =>
    spans.map((span) => {
      const range = document.createRange()
      range.selectNodeContents(span)
      const { left, top, right, bottom } = range.getBoundingClientRect()
      return { left, top, right, bottom }
    }),
  )
type Letters = Awaited<ReturnType<typeof lettersOf>>

/** 오차 1px 안에서 모두 같다. */
function expectSame(values: readonly (number | undefined)[]): void {
  const [first = NaN] = values
  for (const value of values) {
    expect.soft(Math.abs((value ?? NaN) - first), values.join(', ')).toBeLessThanOrEqual(1)
  }
}

/** 글자 크기가 달라 위끝은 다르다. 세로로 겹치면 같은 줄이다. */
function expectSameLine(a: Letters[number] | undefined, b: Letters[number] | undefined): void {
  expect.soft(a?.top).toBeLessThan(b?.bottom ?? NaN)
  expect.soft(b?.top).toBeLessThan(a?.bottom ?? NaN)
}

function expectColumns(rows: readonly Letters[]): void {
  for (const cells of rows) expectSameLine(cells[0], cells.at(-1))
  expectSameLine(rows[1]?.[0], rows[1]?.[1])
  expectSame(rows.map((cells) => cells.at(-1)?.right))
  expectSame(rows.slice(0, 2).map((cells) => cells[1]?.left))
}

function expectStacked([, dagger, ...kindless]: readonly Letters[]): void {
  const [name, kind, price] = dagger ?? []
  expectSame([name?.left, kind?.left])
  expect.soft(kind?.top).toBeGreaterThanOrEqual((name?.bottom ?? NaN) - 1)
  expect.soft(price?.top).toBeGreaterThanOrEqual((name?.bottom ?? NaN) - 1)
  expect.soft(price?.left).toBeGreaterThan(kind?.right ?? NaN)
  expectSameLine(kind, price)
  for (const cells of kindless) expectSame([cells[0]?.left, cells.at(-1)?.left])
}

async function openShop(page: Page): Promise<Locator> {
  const entered: ServerEvent = { type: 'session:entered', characterId: 'c1' }
  await serveGame(page, [entered, roomEvent(makeRoom()), SHOP])
  await page.goto('/')
  const table = gameLog(page).getByRole('region', { name: '상품들' })
  await expect(table.getByRole('button')).toHaveCount(TEXTS.length)
  await page.evaluate(() => document.fonts.ready)
  return table
}

for (const [name, viewport, size] of SCREENS) {
  test(`${name}: 이름, 종류, 값이 넘치지 않고 제자리에 있다`, async ({ page }) => {
    await saveTextSize(page, size)
    await page.setViewportSize(viewport)
    const table = await openShop(page)
    const rows = await table.getByRole('button').all()

    await test.step('글이 모두 있고 겹치거나 가로로 넘치지 않는다', async () => {
      const texts = await Promise.all(rows.map((row) => row.locator('span').allTextContents()))
      expect.soft(texts).toEqual(TEXTS)
      // 문서의 가로 넘침도 함께 본다. 로그의 넘침은 따로 잰다.
      expect.soft(await brokenText(table)).toEqual([])
      const overflow = await gameLog(page).evaluate((it) => it.scrollWidth - it.clientWidth)
      expect.soft(overflow).toBe(0)
    })

    const letters = await Promise.all(rows.map(lettersOf))
    if (viewport !== NARROW_PHONE) {
      await test.step('값의 오른쪽 끝과 종류의 왼쪽 끝이 줄마다 같다', () => {
        expectColumns(letters)
      })
      return
    }
    await test.step('이름 아래에 종류와 값이 있고 손가락으로 누를 만큼 높다', async () => {
      expectStacked(letters)
      for (const row of rows) {
        expect.soft((await rectOf(row)).height).toBeGreaterThanOrEqual(MIN_TOUCH_HEIGHT)
      }
    })
  })
}
