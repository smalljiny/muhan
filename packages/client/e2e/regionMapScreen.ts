import { expect, type Locator, type Page } from '@playwright/test'
import type { MapResultEvent, ServerEvent } from 'shared/protocol'

import type { TextSize } from '../src/components/textSizeStorage'
import { makeMapRoom, mapEvent, SQUARE } from '../src/test/mapFixtures.testutil'
import { makeRoom, roomEvent } from '../src/test/roomFixtures.testutil'
import { serveGame } from './fakeGameServer'
import { DESKTOP, pickMenu, rectOf, saveTextSize } from './screenFit'

// 지역 지도를 여는 e2e 준비와 자리를 재는 도우미. 게임 소켓을 가짜 서버로 바꾼다.

export const LONG = '아주 길고도 긴 이름을 가진 바닷가 절벽 아래의 동굴'

export const PHONE = { width: 390, height: 844 }

/** 넓은 화면에서는 region이고, 화면 전체를 덮는 좁은 화면에서는 dialog다. */
export const mapFrame = (page: Page) =>
  page
    .getByRole('region', { name: '지역 지도' })
    .or(page.getByRole('dialog', { name: '지역 지도' }))
export const picture = (page: Page) => mapFrame(page).getByRole('img')
export const roomTile = (page: Page, roomId: number) =>
  picture(page).locator(`[data-room-id="${roomId}"]`)
export const input = (page: Page) => page.getByRole('textbox', { name: '명령' })

export const near = (actual: number, expected: number, tolerance = 1) =>
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tolerance)

export const centerOf = async (locator: Locator) => {
  const { x, y, width, height } = await rectOf(locator)
  return { x: x + width / 2, y: y + height / 2 }
}

/** 지금 있는 방(광장)이 그림 가운데 있는지. */
export async function expectHereCentered(page: Page) {
  const [tile, center] = [await centerOf(roomTile(page, SQUARE)), await centerOf(picture(page))]
  near(tile.x, center.x, 2)
  near(tile.y, center.y, 2)
}

/** 페이지가 가로로도 세로로도 넘치지 않는지. */
export async function expectNoPageOverflow(page: Page, width: number) {
  const sizes = await page.evaluate(() => {
    const { scrollWidth, scrollHeight, clientHeight } = document.documentElement
    return [scrollWidth, scrollHeight - clientHeight]
  })
  expect(sizes).toEqual([width, 0])
}

export async function enterGame(
  page: Page,
  size: TextSize = 'normal',
  viewport: Readonly<{ width: number; height: number }> = DESKTOP,
) {
  await saveTextSize(page, size)
  const entry: readonly ServerEvent[] = [
    { type: 'session:entered', characterId: 'c1' },
    roomEvent(makeRoom()),
  ]
  const game = await serveGame(page, entry, ({ type }) => type === 'map:view')
  await page.setViewportSize(viewport)
  await page.goto('/')
  await page.evaluate(() => document.fonts.ready)
  return game
}

/** 지도를 청한 것이 모두 count개가 되기를 기다려 답한다. */
export async function answerMap(
  { frames, send }: Awaited<ReturnType<typeof enterGame>>,
  map: MapResultEvent = mapEvent(),
  count = 1,
) {
  await expect.poll(() => frames.length).toBe(count)
  send(map)
}

/** `지도`를 누른다. 좁은 화면이면 메뉴를 거친다. */
export async function pressMap(page: Page, { width }: Readonly<{ width: number; height: number }>) {
  if (width <= 1080) await pickMenu(page, '지도')
  else await page.getByRole('button', { name: '지도', exact: true }).click()
}

export async function openMap(
  page: Page,
  map: MapResultEvent = mapEvent(),
  size: TextSize = 'normal',
  viewport: Readonly<{ width: number; height: number }> = DESKTOP,
) {
  const game = await enterGame(page, size, viewport)
  // 탭 줄과 스크롤 칸을 함께 담은 로그 전체다.
  const log = await rectOf(page.locator('div:has(> div > [role="log"])'))
  await pressMap(page, viewport)
  await answerMap(game, map)
  await expect(mapFrame(page)).toBeVisible()
  return { game, log }
}

export const roomInfo = (page: Page) => mapFrame(page).getByRole('region', { name: '방 정보' })

/** 다른 것에 가려지거나 그림 밖으로 나가지 않고 다 보이는지. */
export async function expectShown(page: Page, tile: Locator) {
  const [inner, outer] = [await rectOf(tile), await rectOf(picture(page))]
  expect(inner.x).toBeGreaterThanOrEqual(outer.x - 1)
  expect(inner.y).toBeGreaterThanOrEqual(outer.y - 1)
  expect(inner.x + inner.width).toBeLessThanOrEqual(outer.x + outer.width + 1)
  expect(inner.y + inner.height).toBeLessThanOrEqual(outer.y + outer.height + 1)
}

export const listToggle = (page: Page) => mapFrame(page).getByRole('button', { name: '목록' })
export const roomList = (page: Page) => mapFrame(page).getByRole('region', { name: /방 목록$/ })

/** 목록이 화면의 몇 배로 길어지게 늘어놓은 방. */
export const manyRooms = () =>
  Array.from({ length: 60 }, (_, index) =>
    makeMapRoom({ roomId: 100 + index, name: `방 ${index}`, x: index, y: 0 }),
  )
