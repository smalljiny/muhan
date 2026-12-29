import { expect, test, type Page } from '@playwright/test'

import {
  FOUNTAIN_ROOM,
  makeMapRoom,
  mapEvent,
  SQUARE,
  streetMapEvent,
  unlocatedMapEvent,
} from '../src/test/mapFixtures.testutil'
import {
  answerMap,
  centerOf,
  enterGame,
  expectHereCentered,
  expectNoPageOverflow,
  expectShown,
  input,
  listToggle,
  LONG,
  manyRooms,
  mapFrame,
  near,
  openMap,
  PHONE,
  picture,
  roomInfo,
  roomList,
  roomTile,
} from './regionMapScreen'
import { DESKTOP, rectOf } from './screenFit'

// 지역 지도의 자리와 조작 e2e — 로그를 덮는지, 지금 방이 가운데 오는지, 끈 만큼 움직이는지는 jsdom이 모른다.
// 휴대폰에만 있는 것은 regionMapPhone.spec.ts가 본다.

for (const size of ['normal', 'larger'] as const) {
  test(`${size}: 로그 자리를 덮고 지금 있는 방이 지도 가운데 있다`, async ({ page }) => {
    const { log } = await openMap(page, mapEvent(), size)

    expect(await rectOf(mapFrame(page))).toEqual(log)
    await expectHereCentered(page)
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
  await answerMap(game, mapEvent(), 2)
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
  const street = streetMapEvent()
  await answerMap(game, { ...street, region: { ...street.region, rooms: corners } }, 2)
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
    await answerMap(game, streetMapEvent(), 2)
    expect(game.frames[1]).toMatchObject({ type: 'map:view', regionId: 6 })

    await expect(mapFrame(page).getByRole('heading')).toHaveText('마을 거리')
    for (const tile of await picture(page).locator('[data-room-id]').all()) {
      await expectShown(page, tile)
    }
  })
}

const bottomOf = ({ y, height }: Awaited<ReturnType<typeof rectOf>>) => y + height

test('마우스 없이 `지도` 명령으로 열고, 목록으로 바꾸고, 지역을 바꾸고, Esc로 닫으면 초점이 입력줄에 있다', async ({
  page,
}) => {
  const game = await enterGame(page)
  await input(page).focus()
  await page.keyboard.insertText('지도')
  await page.keyboard.press('Enter')
  await answerMap(game)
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
  await answerMap(game, streetMapEvent(), 2)
  expect(game.frames[1]).toMatchObject({ type: 'map:view', regionId: 6 })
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
    await answerMap(game, mapEvent({ rooms }, 120), 2)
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
  await answerMap(game, { ...street, region: { ...street.region, rooms } }, 2)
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

test('목록을 보는 동안에도 지도의 초점 테두리가 끊기지 않는다', async ({ page }) => {
  const { game } = await openMap(page, mapEvent({ rooms: manyRooms() }, 130))
  await listToggle(page).click()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Enter')
  await answerMap(game, mapEvent({ rooms: manyRooms() }, 130), 2)
  await expect(mapFrame(page)).toBeFocused()

  const { x, y, width, height } = await rectOf(mapFrame(page))
  for (const left of [x, x + width - 1]) {
    const shot = await page.screenshot({ clip: { x: left, y, width: 1, height } })
    const colors = await page.evaluate(async (data) => {
      const image = new Image()
      image.src = `data:image/png;base64,${data}`
      await image.decode()
      const context = new OffscreenCanvas(image.width, image.height).getContext('2d')
      context?.drawImage(image, 0, 0)
      const pixels = context?.getImageData(0, 0, image.width, image.height).data ?? []
      const seen = new Set<string>()
      for (let at = 0; at < pixels.length; at += 4) seen.add(pixels.slice(at, at + 3).join())
      return [...seen]
    }, shot.toString('base64'))
    expect(colors).toEqual(['242,211,94'])
  }
})
