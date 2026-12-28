import { expect, test, type Locator, type Page } from '@playwright/test'
import type { MapResultEvent, ServerEvent } from 'shared/protocol'

import type { TextSize } from '../src/components/textSizeStorage'
import {
  FOUNTAIN_ROOM,
  makeMapRoom,
  mapEvent,
  SQUARE,
  unlocatedMapEvent,
} from '../src/test/mapFixtures.testutil'
import { makeRoom, roomEvent } from '../src/test/roomFixtures.testutil'
import { serveGame } from './fakeGameServer'
import { DESKTOP, rectOf, saveTextSize } from './screenFit'

// 지역 지도의 자리와 가운데 e2e — 로그를 덮는지, 지금 방이 가운데 오는지는 jsdom이 모른다. 게임 소켓을 가짜 서버로 바꾼다.

const LONG = '아주 길고도 긴 이름을 가진 바닷가 절벽 아래의 동굴'

const PHONE = { width: 390, height: 844 }

const mapFrame = (page: Page) => page.getByRole('region', { name: '지역 지도' })
const picture = (page: Page) => mapFrame(page).getByRole('img')
const roomTile = (page: Page, roomId: number) => picture(page).locator(`[data-room-id="${roomId}"]`)
const input = (page: Page) => page.getByRole('textbox', { name: '명령' })

const centerOf = async (locator: Locator) => {
  const { x, y, width, height } = await rectOf(locator)
  return { x: x + width / 2, y: y + height / 2 }
}

async function openMap(
  page: Page,
  map: MapResultEvent = mapEvent(),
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
  const log = await rectOf(page.locator('div:has(> [role="log"])'))
  if (viewport.width <= 1080) await page.getByRole('button', { name: '방', exact: true }).click()
  await page.getByRole('button', { name: '지도', exact: true }).click()
  await expect.poll(() => game.frames.length).toBe(1)
  game.send(map)
  await expect(mapFrame(page)).toBeVisible()
  return { game, log }
}

for (const size of ['normal', 'larger'] as const) {
  test(`${size}: 로그 자리를 덮고 지금 있는 방이 지도 가운데 있다`, async ({ page }) => {
    const { log } = await openMap(page, mapEvent(), size)

    expect(await rectOf(mapFrame(page))).toEqual(log)
    const [tile, center] = [await centerOf(roomTile(page, SQUARE)), await centerOf(picture(page))]
    expect(Math.abs(tile.x - center.x)).toBeLessThanOrEqual(2)
    expect(Math.abs(tile.y - center.y)).toBeLessThanOrEqual(2)
    // 탭과 로그는 지도에 가려 누를 수 없다.
    const covered = await page.evaluate(
      ([x, y]) => document.elementFromPoint(x, y)?.closest('section')?.ariaLabel,
      [log.x + 30, log.y + 20] as const,
    )
    expect(covered).toBe('지역 지도')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(DESKTOP.width)
  })
}

test('방은 배치대로 놓이고, 선은 두 방의 가운데를 잇고, 모르는 출구의 `?`는 그 방향에 있다', async ({
  page,
}) => {
  await openMap(page)
  const [square, fountain] = [
    await centerOf(roomTile(page, SQUARE)),
    await centerOf(roomTile(page, FOUNTAIN_ROOM.roomId)),
  ]
  expect(fountain.y).toBeLessThan(square.y)
  expect(Math.abs(fountain.x - square.x)).toBeLessThanOrEqual(1)

  const line = await rectOf(picture(page).locator('line[data-kind="path"]'))
  expect(Math.abs(line.y - fountain.y)).toBeLessThanOrEqual(2)
  expect(Math.abs(line.y + line.height - square.y)).toBeLessThanOrEqual(2)

  const mark = await rectOf(picture(page).locator('[data-unknown-exit]'))
  const tile = await rectOf(roomTile(page, SQUARE))
  expect(mark.x).toBeGreaterThan(tile.x + tile.width)
  expect(Math.abs(mark.y + mark.height / 2 - square.y)).toBeLessThanOrEqual(2)
})

for (const size of ['normal', 'larger'] as const) {
  test(`${size}: 긴 이름은 칸 안에서 줄인다`, async ({ page }) => {
    const rooms = [makeMapRoom({ name: LONG }), { ...FOUNTAIN_ROOM, name: '' }]
    await openMap(page, mapEvent({ rooms }), size)

    const tiles = picture(page).locator('[data-room-id], [data-region-exit]')
    const cuts = await tiles.evaluateAll((all) =>
      all.map((it) => [it.scrollHeight - it.clientHeight, it.scrollWidth - it.clientWidth]),
    )
    expect(cuts).toEqual([
      [0, 0],
      [0, 0],
      [0, 0],
      [0, 0],
    ])
  })
}

test('지금 있는 곳을 모르면 알리고, 그린 것 전체의 가운데를 보인다', async ({ page }) => {
  await openMap(page, unlocatedMapEvent())

  await expect(mapFrame(page).getByText('지금 있는 곳을 알 수 없습니다')).toBeVisible()
  const tiles = await picture(page).locator('[data-room-id], [data-region-exit]').all()
  const rects = await Promise.all(tiles.map(rectOf))
  const middle =
    (Math.min(...rects.map((it) => it.x)) + Math.max(...rects.map((it) => it.x + it.width))) / 2
  expect(Math.abs(middle - (await centerOf(picture(page))).x)).toBeLessThanOrEqual(2)
})

test('명령으로 열고 Esc로 닫으면 로그가 다시 보이고 초점이 입력줄에 있다', async ({ page }) => {
  const { game } = await openMap(page)
  await page.keyboard.press('Escape')
  await expect(mapFrame(page)).toHaveCount(0)
  await expect(page.getByRole('button', { name: '지도', exact: true })).toBeFocused()

  await input(page).fill('지도')
  await input(page).press('Enter')
  await expect.poll(() => game.frames.length).toBe(2)
  game.send(mapEvent())
  await expect(mapFrame(page)).toBeFocused()
  await page.getByRole('log', { name: '기록' }).focus()
  await page.keyboard.press('Escape')

  await expect(mapFrame(page)).toHaveCount(0)
  await expect(input(page)).toBeFocused()
})

/** 문서를 한 바퀴 도는 동안 지도에 가려진 곳으로 초점이 간 횟수. */
async function coveredStops(page: Page, key: 'Tab' | 'Shift+Tab') {
  const stops: boolean[] = []
  for (let count = 0; count < 40; count += 1) {
    await page.keyboard.press(key)
    stops.push(
      await page.evaluate(() => {
        const { activeElement } = document
        if (activeElement === null || activeElement === document.body) return false
        const { x, y, width, height } = activeElement.getBoundingClientRect()
        const top = document.elementFromPoint(x + width / 2, y + height / 2)
        const map = document.querySelector('section[aria-label="지역 지도"]')
        return map !== null && map.contains(top) && !map.contains(activeElement)
      }),
    )
  }
  return stops.filter(Boolean).length
}

for (const [label, viewport] of [
  ['1440px', DESKTOP],
  ['390px', PHONE],
] as const) {
  test(`${label}: 지도가 열린 동안 Tab도 Shift+Tab도 가려진 곳으로 가지 않는다`, async ({
    page,
  }) => {
    const { game } = await openMap(page, mapEvent(), 'normal', viewport)
    const items = [{ name: '단검', price: 30 }]
    game.send({ type: 'shop:list', items })
    await expect(page.getByRole('log', { name: '기록' })).toContainText('단검')

    expect(await coveredStops(page, 'Tab')).toBe(0)
    expect(await coveredStops(page, 'Shift+Tab')).toBe(0)

    await page.keyboard.press('Escape')
    await expect(mapFrame(page)).toHaveCount(0)
    await page.getByRole('button', { name: '전투' }).focus()
    await page.keyboard.press('Shift+Tab')
    await expect(page.getByRole('button', { name: '전체' })).toBeFocused()
  })
}

test('390px: 방 패널에서 열면 패널이 지도와 겹치지 않고, 닫으면 돌아온다', async ({ page }) => {
  await openMap(page, mapEvent(), 'normal', PHONE)
  const mapButton = page.getByRole('button', { name: '지도', exact: true })
  await expect(mapFrame(page)).toBeFocused()
  await expect(mapButton).toBeHidden()
  // trial은 다른 것에 가려져 누를 수 없으면 실패한다.
  await page.getByRole('button', { name: '봐', exact: true }).click({ trial: true })

  await page.keyboard.press('Escape')
  await expect(mapButton).toBeFocused()
})

test('Esc를 누르고 있어도 지도만 닫고 입력줄의 글은 남는다', async ({ page }) => {
  await openMap(page)
  await input(page).fill('사과')

  await page.keyboard.down('Escape')
  await expect(mapFrame(page)).toHaveCount(0)
  await input(page).focus()
  await page.keyboard.down('Escape')
  await expect(input(page)).toHaveValue('사과')

  await page.keyboard.up('Escape')
  await page.keyboard.press('Escape')
  await expect(input(page)).toHaveValue('')
})
