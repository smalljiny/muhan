import { expect, test, type Locator, type Page } from '@playwright/test'
import type { MapResultEvent, ServerEvent } from 'shared/protocol'

import type { TextSize } from '../src/components/textSizeStorage'
import {
  FOUNTAIN_ROOM,
  makeMapRoom,
  mapEvent,
  SQUARE,
  streetMapEvent,
  unlocatedMapEvent,
} from '../src/test/mapFixtures.testutil'
import { makeRoom, roomEvent } from '../src/test/roomFixtures.testutil'
import { serveGame } from './fakeGameServer'
import { DESKTOP, rectOf, saveTextSize } from './screenFit'

// 지역 지도의 자리와 조작 e2e — 로그를 덮는지, 지금 방이 가운데 오는지, 끈 만큼 움직이는지는 jsdom이 모른다. 게임 소켓을 가짜 서버로 바꾼다.

const LONG = '아주 길고도 긴 이름을 가진 바닷가 절벽 아래의 동굴'

const PHONE = { width: 390, height: 844 }

const mapFrame = (page: Page) => page.getByRole('region', { name: '지역 지도' })
const picture = (page: Page) => mapFrame(page).getByRole('img')
const roomTile = (page: Page, roomId: number) => picture(page).locator(`[data-room-id="${roomId}"]`)
const input = (page: Page) => page.getByRole('textbox', { name: '명령' })

const near = (actual: number, expected: number, tolerance = 1) =>
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tolerance)

const centerOf = async (locator: Locator) => {
  const { x, y, width, height } = await rectOf(locator)
  return { x: x + width / 2, y: y + height / 2 }
}

/** 페이지가 가로로도 세로로도 넘치지 않는지. */
async function expectNoPageOverflow(page: Page, width: number) {
  const sizes = await page.evaluate(() => {
    const { scrollWidth, scrollHeight, clientHeight } = document.documentElement
    return [scrollWidth, scrollHeight - clientHeight]
  })
  expect(sizes).toEqual([width, 0])
}

async function enterGame(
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

async function openMap(
  page: Page,
  map: MapResultEvent = mapEvent(),
  size: TextSize = 'normal',
  viewport: Readonly<{ width: number; height: number }> = DESKTOP,
) {
  const game = await enterGame(page, size, viewport)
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
    near(tile.x, center.x, 2)
    near(tile.y, center.y, 2)
    // 탭과 로그는 지도에 가려 누를 수 없다.
    const covered = await page.evaluate(
      ([x, y]) => document.elementFromPoint(x, y)?.closest('section')?.ariaLabel,
      [log.x + 30, log.y + 20] as const,
    )
    expect(covered).toBe('지역 지도')
    await expectNoPageOverflow(page, DESKTOP.width)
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
  near(fountain.x, square.x)

  const line = await rectOf(picture(page).locator('line[data-kind="path"]'))
  near(line.y, fountain.y, 2)
  near(line.y + line.height, square.y, 2)

  const mark = await rectOf(picture(page).locator('[data-unknown-exit]'))
  const tile = await rectOf(roomTile(page, SQUARE))
  expect(mark.x).toBeGreaterThan(tile.x + tile.width)
  near(mark.y + mark.height / 2, square.y, 2)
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
  near(middle, (await centerOf(picture(page))).x, 2)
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

const roomInfo = (page: Page) => mapFrame(page).getByRole('region', { name: '방 정보' })

/** 다른 것에 가려지거나 그림 밖으로 나가지 않고 다 보이는지. */
async function expectShown(page: Page, tile: Locator) {
  const [inner, outer] = [await rectOf(tile), await rectOf(picture(page))]
  expect(inner.x).toBeGreaterThanOrEqual(outer.x - 1)
  expect(inner.y).toBeGreaterThanOrEqual(outer.y - 1)
  expect(inner.x + inner.width).toBeLessThanOrEqual(outer.x + outer.width + 1)
  expect(inner.y + inner.height).toBeLessThanOrEqual(outer.y + outer.height + 1)
}

test('마우스로 끈 만큼 그림이 움직이고, 손을 떼도 방이 골라지지 않는다', async ({ page }) => {
  const { game } = await openMap(page)
  const square = roomTile(page, SQUARE)
  const from = await centerOf(square)

  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x - 60, from.y + 40, { steps: 5 })
  await page.mouse.move(from.x - 130, from.y + 90, { steps: 5 })
  await page.mouse.up()

  const to = await centerOf(square)
  near(to.x, from.x - 130)
  near(to.y, from.y + 90)
  await expect(roomInfo(page)).toHaveCount(0)
  expect(await page.evaluate(() => getSelection()?.toString())).toBe('')

  // 떼고 나서 움직인 마우스는 따라가지 않고, 끌지 않고 누르면 고른다.
  await page.mouse.move(from.x, from.y)
  expect(await centerOf(square)).toEqual(to)
  await square.click()
  await expect(roomInfo(page)).toBeVisible()
  // 여는 청 말고는 보낸 것이 없다.
  expect(game.frames).toHaveLength(1)
})

test('브라우저가 화면 밖의 방을 보이려 해도 그림은 스크롤되지 않는다', async ({ page }) => {
  const far = makeMapRoom({ roomId: 7, x: 30, y: 30 })
  await openMap(page, mapEvent({ rooms: [makeMapRoom(), far] }))
  const before = await rectOf(roomTile(page, SQUARE))
  // 페이지에서 찾기와 초점 이동이 부르는 것과 같다.
  await roomTile(page, 7).evaluate((it) => it.scrollIntoView())
  expect(await rectOf(roomTile(page, SQUARE))).toEqual(before)
})

test('그림 밖까지 끌어도 마우스를 따라가고, 거기서 떼면 끝난다', async ({ page }) => {
  // 광장이 밀려나도 보일 방을 두어, 끈 만큼 다 움직이게 한다.
  const far = makeMapRoom({ roomId: 7, x: 7, y: 3 })
  await openMap(page, mapEvent({ rooms: [makeMapRoom(), far] }))
  const [square, frame] = [roomTile(page, SQUARE), await rectOf(mapFrame(page))]
  const from = await centerOf(square)
  const outside = frame.x - 100
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(outside, from.y, { steps: 5 })
  await page.mouse.up()
  const dropped = await centerOf(square)
  near(dropped.x - from.x, outside - from.x)
  near(dropped.y, from.y)

  await page.mouse.move(from.x, from.y, { steps: 3 })
  expect(await centerOf(square)).toEqual(dropped)
})

test('바퀴로 키우고 줄여도 가리킨 방은 제자리에 있고 페이지는 움직이지 않는다', async ({
  page,
}) => {
  await openMap(page)
  const fountain = roomTile(page, FOUNTAIN_ROOM.roomId)
  const [at, before] = [await centerOf(fountain), await rectOf(fountain)]
  await page.mouse.move(at.x, at.y)

  for (const deltaY of [-300, 500]) {
    await page.mouse.wheel(0, deltaY)
    await expect
      .poll(async () => Math.sign((await rectOf(fountain)).width - before.width))
      .toBe(-Math.sign(deltaY))
    const now = await centerOf(fountain)
    near(now.x, at.x)
    near(now.y, at.y)
  }
  expect(await page.evaluate(() => [scrollX, scrollY, visualViewport?.scale])).toEqual([0, 0, 1])
})

test('Tab으로 그림에 가면 초점이 보이고, 화살표 키로 옮긴다', async ({ page }) => {
  await openMap(page)
  for (let count = 0; count < 6; count += 1) await page.keyboard.press('Tab')
  await expect(picture(page)).toBeFocused()
  expect(await picture(page).evaluate((it) => getComputedStyle(it).outlineStyle)).toBe('solid')

  const before = await centerOf(roomTile(page, SQUARE))
  await page.keyboard.press('ArrowRight')
  const after = await centerOf(roomTile(page, SQUARE))
  expect(after.x).toBeLessThan(before.x)
  near(after.y, before.y)
})

for (const [label, viewport, size] of [
  ['1440px', DESKTOP, 'normal'],
  ['390px', PHONE, 'normal'],
  ['390px 더 크게', PHONE, 'larger'],
] as const) {
  test(`${label}: 가장자리의 방을 눌러도 정보가 그 방을 가리지 않는다`, async ({ page }) => {
    // 광장의 오른쪽 아래에 방을 둔다. 폭에 따라 화면 끝에 걸친다.
    const far = viewport === DESKTOP ? { x: 5, y: 5 } : { x: 3, y: 4 }
    const corner = makeMapRoom({ roomId: 7, name: LONG, ...far, longDesc: `${LONG}\n`.repeat(40) })
    await openMap(page, mapEvent({ rooms: [makeMapRoom(), corner] }), size, viewport)
    const [square, tile] = [roomTile(page, SQUARE), roomTile(page, 7)]
    const { x, y } = await rectOf(tile)
    const before = await rectOf(square)

    await page.mouse.click(x + 5, y + 5)

    await expect(roomInfo(page).getByRole('heading')).toHaveText(LONG)
    await expectShown(page, tile)
    // 긴 설명은 정보 칸 안에서만 스크롤한다.
    expect(await roomInfo(page).evaluate((it) => it.scrollHeight > it.clientHeight)).toBe(true)
    await expectNoPageOverflow(page, viewport.width)

    // 정보를 닫아 넓어져도 보이던 것은 제자리다.
    const shown = await rectOf(square)
    expect([shown.x, shown.y]).not.toEqual([before.x, before.y])
    await page.getByRole('button', { name: '정보 닫기' }).click()
    const closed = await rectOf(square)
    near(closed.x, shown.x)
    near(closed.y, shown.y)
  })
}

for (const [label, viewport, height] of [
  ['1440px', DESKTOP, 500],
  ['390px', PHONE, 600],
] as const) {
  test(`${label}: 연 채로 창이 낮아져도 방이 하나는 보인다`, async ({ page }) => {
    await openMap(page, mapEvent({ rooms: [makeMapRoom({ exits: [] })] }), 'normal', viewport)
    // 하나뿐인 방을 화면의 맨 아래까지 옮긴다.
    await picture(page).focus()
    for (let count = 0; count < 10; count += 1) await page.keyboard.press('ArrowUp')
    await page.setViewportSize({ width: viewport.width, height })
    await expect(async () => expectShown(page, roomTile(page, SQUARE))).toPass({ timeout: 3000 })
  })
}

test('390px 더 크게: 가장 긴 지역도 전체가 보인다', async ({ page }) => {
  // 광장의 북쪽: 가로 9칸, 세로 33칸.
  const corners = [
    makeMapRoom({ roomId: 101, x: 0, y: 0, exits: [] }),
    makeMapRoom({ roomId: 102, x: 8, y: 32, exits: [] }),
  ]
  const { game } = await openMap(page, mapEvent(), 'larger', PHONE)
  await mapFrame(page).getByRole('combobox').selectOption('마을 거리')
  await expect.poll(() => game.frames.length).toBe(2)
  const street = streetMapEvent()
  game.send({ ...street, region: { ...street.region, rooms: corners } })
  await expect(mapFrame(page).getByRole('heading')).toHaveText('마을 거리')
  for (const { roomId } of corners) await expectShown(page, roomTile(page, roomId))
})

test('가려지지 않을 방을 누르면 그림이 움직이지 않는다', async ({ page }) => {
  await openMap(page)
  const before = await rectOf(roomTile(page, FOUNTAIN_ROOM.roomId))
  await roomTile(page, SQUARE).click()
  await expect(roomInfo(page)).toBeVisible()
  const after = await rectOf(roomTile(page, FOUNTAIN_ROOM.roomId))
  near(after.x, before.x)
  near(after.y, before.y)
})

for (const [label, viewport] of [
  ['1440px', DESKTOP],
  ['390px', PHONE],
] as const) {
  test(`${label}: 선택 창에서 고른 지역에 지금 방이 없으면 전체가 보인다`, async ({ page }) => {
    const { game } = await openMap(page, mapEvent(), 'normal', viewport)
    await mapFrame(page).getByRole('combobox').selectOption('마을 거리')
    await expect.poll(() => game.frames.length).toBe(2)
    expect(game.frames[1]).toMatchObject({ type: 'map:view', regionId: 6 })
    game.send(streetMapEvent())

    await expect(mapFrame(page).getByRole('heading')).toHaveText('마을 거리')
    for (const tile of await picture(page).locator('[data-room-id]').all()) {
      await expectShown(page, tile)
    }
  })
}

const listToggle = (page: Page) => mapFrame(page).getByRole('button', { name: '목록' })
const roomList = (page: Page) => mapFrame(page).getByRole('region', { name: /방 목록$/ })

const bottomOf = ({ y, height }: Awaited<ReturnType<typeof rectOf>>) => y + height

/** 목록이 화면의 몇 배로 길어지게 늘어놓은 방. */
const manyRooms = () =>
  Array.from({ length: 60 }, (_, index) =>
    makeMapRoom({ roomId: 100 + index, name: `방 ${index}`, x: index, y: 0 }),
  )

test('마우스 없이 `지도` 명령으로 열고, 목록으로 바꾸고, 지역을 바꾸고, Esc로 닫으면 초점이 입력줄에 있다', async ({
  page,
}) => {
  const game = await enterGame(page)
  await input(page).focus()
  await page.keyboard.insertText('지도')
  await page.keyboard.press('Enter')
  await expect.poll(() => game.frames.length).toBe(1)
  game.send(mapEvent())
  await expect(mapFrame(page)).toBeFocused()

  const picker = mapFrame(page).getByRole('combobox')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await expect(picker).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(listToggle(page)).toBeFocused()
  await page.keyboard.press('Space')
  await expect(roomList(page).getByRole('listitem').first()).toHaveText(
    '광장, 지금 있는 방. 북: 분수대. 동: 안 가 본 곳. 서: 마을 거리 지역. 밑: 안 가 본 곳.',
  )

  await page.keyboard.press('Shift+Tab')
  await expect(picker).toBeFocused()
  // 고르는 키는 운영체제마다 달라(macOS는 창을 띄운다) 값만 바꾼다.
  await picker.selectOption('마을 거리')
  await expect.poll(() => game.frames.length).toBe(2)
  expect(game.frames[1]).toMatchObject({ type: 'map:view', regionId: 6 })
  game.send(streetMapEvent())
  await expect(roomList(page).getByRole('listitem')).toHaveText([
    '골목길. 나갈 곳이 없다.',
    '막다른 길. 나갈 곳이 없다.',
  ])
  await expect(mapFrame(page).getByRole('status')).toHaveText('마을 거리 지도')

  await page.keyboard.press('Escape')
  await expect(mapFrame(page)).toHaveCount(0)
  await expect(input(page)).toBeFocused()
})

for (const [label, viewport, size] of [
  ['1440px', DESKTOP, 'normal'],
  ['390px', PHONE, 'normal'],
  ['320px 더 크게', { width: 320, height: 640 }, 'larger'],
] as const) {
  test(`${label}: 목록을 열면 지금 있는 방이 가운데 보이고, 목록 칸만 스크롤한다`, async ({
    page,
  }) => {
    const rooms = manyRooms()
    const { game } = await openMap(page, mapEvent({ rooms }, 130), size, viewport)
    const [frame, list] = [await rectOf(mapFrame(page)), roomList(page)]
    const here = list.getByRole('listitem').filter({ hasText: '지금 있는 방' })
    const expectCentered = async (name: string) => {
      await expect(here).toContainText(name)
      const [item, pane] = [await rectOf(here), await rectOf(list)]
      if (item.height > pane.height) near(item.y, pane.y)
      else near(item.y + item.height / 2, pane.y + pane.height / 2)
      expect(await rectOf(mapFrame(page))).toEqual(frame)
      await expectNoPageOverflow(page, viewport.width)
    }
    await listToggle(page).click()
    await expectCentered('방 30')
    await expect(listToggle(page)).toBeFocused()

    // 그림을 보는 사이 옮겼다.
    await listToggle(page).click()
    game.send(mapEvent({ rooms }, 140))
    await expect(roomTile(page, 140)).toHaveAttribute('data-here')
    await listToggle(page).click()
    await expectCentered('방 40')

    // 목록인 채로 닫았다가 다시 연다.
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: '지도', exact: true }).click()
    await expect.poll(() => game.frames.length).toBe(2)
    game.send(mapEvent({ rooms }, 120))
    await expectCentered('방 20')
  })

  test(`${label}: 목록은 그림의 자리를 덮고, Tab 한 번에 닿아 키보드로 끝까지 읽는다`, async ({
    page,
  }) => {
    const long = makeMapRoom({ roomId: 7, name: LONG.replaceAll(' ', ''), exits: [] })
    await openMap(page, mapEvent({ rooms: [...manyRooms(), long] }, 100), size, viewport)
    const area = await rectOf(picture(page))
    await listToggle(page).click()

    const list = roomList(page)
    expect(await rectOf(list)).toEqual(area)
    await expect(picture(page)).toHaveCount(0)
    await page.keyboard.press('Tab')
    await expect(list).toBeFocused()
    expect(await list.evaluate((it) => getComputedStyle(it).outlineStyle)).toBe('solid')

    await page.keyboard.press('End')
    const last = list.getByRole('listitem').last()
    // 스크롤이 px에 맞춰져 끝의 1px 미만이 잘릴 수 있다.
    await expect
      .poll(async () => Math.abs(bottomOf(await rectOf(last)) - bottomOf(area)))
      .toBeLessThanOrEqual(1)
    expect(await list.evaluate((it) => it.scrollWidth - it.clientWidth)).toBe(0)
    await expectNoPageOverflow(page, viewport.width)
    for (const name of ['닫기', '목록', '확대', '축소']) {
      await expect(mapFrame(page).getByRole('button', { name })).toBeInViewport({ ratio: 1 })
    }

    // 목록 안에는 멈추는 곳이 없어 다음 Tab은 지도를 나간다.
    await page.keyboard.press('Tab')
    expect(await mapFrame(page).evaluate((it) => it.contains(document.activeElement))).toBe(false)
  })
}

test('목록을 읽는 사이 지도를 다시 받아도 읽던 방이 제자리에 있고, 지역이 바뀌면 맨 위다', async ({
  page,
}) => {
  const rooms = manyRooms()
  const { game } = await openMap(page, mapEvent({ rooms }, 100))
  await listToggle(page).click()
  const list = roomList(page)
  await list.evaluate((it) => it.scrollTo(0, 900))
  const reading = list.getByRole('listitem').filter({ hasText: /^방 30[.,]/ })
  const before = await rectOf(reading)

  // 옮기면서 앞쪽에 새로 안 방이 끼어든다.
  const found = makeMapRoom({ roomId: 7, name: '새로 안 방' })
  game.send(mapEvent({ rooms: [found, ...rooms] }, 130))
  await expect(reading).toContainText('지금 있는 방')
  await expect.poll(async () => Math.abs((await rectOf(reading)).y - before.y)).toBeLessThan(2)

  const street = streetMapEvent()
  await mapFrame(page).getByRole('combobox').selectOption('마을 거리')
  await expect.poll(() => game.frames.length).toBe(2)
  game.send({ ...street, region: { ...street.region, rooms } })
  await expect(mapFrame(page).getByRole('heading')).toHaveText('마을 거리')
  expect(await list.evaluate((it) => it.scrollTop)).toBe(0)
})

test('목록을 보고 돌아오면 그림의 자리와 배율이 그대로고, 그사이 창이 바뀌어도 방이 보인다', async ({
  page,
}) => {
  await openMap(page, mapEvent({ rooms: [makeMapRoom({ exits: [] })] }))
  const square = roomTile(page, SQUARE)
  await picture(page).focus()
  for (let count = 0; count < 10; count += 1) await page.keyboard.press('ArrowUp')
  await page.getByRole('button', { name: '확대' }).click()
  const before = await rectOf(square)

  await listToggle(page).click()
  // 목록 위에서 굴린 바퀴는 뒤의 그림을 키우지 않는다.
  await roomList(page).hover()
  await page.mouse.wheel(0, -300)
  await listToggle(page).click()
  expect(await rectOf(square)).toEqual(before)

  await listToggle(page).click()
  await page.setViewportSize({ width: DESKTOP.width, height: 500 })
  await listToggle(page).click()
  await expect(async () => expectShown(page, square)).toPass({ timeout: 3000 })
})

test.describe('손가락', () => {
  test.use({ hasTouch: true })

  test('한 손가락으로 끈 만큼 움직이고, 페이지는 움직이지 않고 방도 골라지지 않는다', async ({
    page,
  }) => {
    await openMap(page, mapEvent(), 'normal', PHONE)
    const square = roomTile(page, SQUARE)
    const from = await centerOf(square)
    const cdp = await page.context().newCDPSession(page)
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', moved?: number) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: moved === undefined ? [] : [{ x: from.x + moved, y: from.y + moved }],
      })
    await touch('touchStart', 0)
    for (const moved of [20, 40, 60]) await touch('touchMove', moved)
    await touch('touchEnd')

    await expect.poll(async () => (await centerOf(square)).x).toBeGreaterThan(from.x + 40)
    const to = await centerOf(square)
    near(to.x, from.x + 60, 2)
    near(to.y, from.y + 60, 2)
    await expect(roomInfo(page)).toHaveCount(0)
    expect(await page.evaluate(() => [scrollX, scrollY])).toEqual([0, 0])
  })

  test('두 손가락으로 키우면 그 사이가 제자리에 있고, 페이지는 커지지 않고 방도 골라지지 않는다', async ({
    page,
  }) => {
    await openMap(page, mapEvent(), 'normal', PHONE)
    const square = roomTile(page, SQUARE)
    const [at, before] = [await centerOf(square), await rectOf(square)]
    const cdp = await page.context().newCDPSession(page)
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', gap?: number) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints:
          gap === undefined
            ? []
            : [
                { x: at.x - gap, y: at.y, id: 0 },
                { x: at.x + gap, y: at.y, id: 1 },
              ],
      })
    await touch('touchStart', 30)
    for (const gap of [35, 40, 45]) await touch('touchMove', gap)
    await touch('touchEnd')

    await expect.poll(async () => (await rectOf(square)).width).toBeGreaterThan(before.width * 1.4)
    const after = await rectOf(square)
    near(after.width / before.width, 1.5, 0.05)
    near(after.x + after.width / 2, at.x, 2)
    near(after.y + after.height / 2, at.y, 2)
    await expect(roomInfo(page)).toHaveCount(0)
    expect(await page.evaluate(() => [scrollX, scrollY, visualViewport?.scale])).toEqual([0, 0, 1])

    await square.tap()
    await expect(roomInfo(page)).toBeVisible()
  })
})
