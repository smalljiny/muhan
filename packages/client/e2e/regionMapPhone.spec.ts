import { expect, test, type Page } from '@playwright/test'

import { RAPID_PRESS_MS } from '../src/components/pressOnce'
import type { TextSize } from '../src/components/textSizeStorage'
import { makeMapRoom, mapEvent, SQUARE } from '../src/test/mapFixtures.testutil'
import { makeRoom, roomEvent } from '../src/test/roomFixtures.testutil'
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
import { menuButton, pickMenu, rectOf } from './screenFit'

// 휴대폰의 지역 지도 e2e — 출구 줄 끝의 `메뉴`, 화면 전체로 여는 지도, 손가락. 덮는지와 제자리에 있는지는 jsdom이 모른다.

const NARROW_PHONE = { width: 320, height: 640 }
const LANDSCAPE = { width: 844, height: 390 }
const PHONE_KEYBOARD = { width: 390, height: 450 }
const TOUCH_SIZE = 44

const MANY_EXITS = ['동', '서', '남', '북', '위', '밑', '휴게실', '대장간', '선착장', '비밀통로']

/** 방 패널의 `지도`. */
const mapButton = (page: Page) =>
  page.locator('#room-panel').getByRole('button', { name: '지도', exact: true })
const exitRow = (page: Page) => page.getByRole('list', { name: '출구', exact: true })
const closeButton = (page: Page) =>
  mapFrame(page).getByRole('button', { name: '닫기', exact: true })

/** 화면을 40px 간격으로 짚어 지도가 아닌 것이 맨 위에 있는 자리. */
const uncoveredSpots = (page: Page) =>
  page.evaluate(() => {
    const spots: string[] = []
    for (let x = 1; x < innerWidth; x += 40) {
      for (let y = 1; y < innerHeight; y += 40) {
        const top = document.elementFromPoint(x, y)
        if (top?.closest('[aria-label="지역 지도"]') == null) spots.push(`${x},${y}`)
      }
    }
    return spots
  })

for (const [label, viewport, size] of [
  ['390px', PHONE, 'normal'],
  ['320px 더 크게', NARROW_PHONE, 'larger'],
  ['눕힌 휴대폰', LANDSCAPE, 'normal'],
] as const) {
  test(`${label}: 출구 줄을 끝까지 밀어도 \`메뉴\`는 화면 안의 제자리에 있고 44px 이상이다`, async ({
    page,
  }) => {
    const game = await enterGame(page, size, viewport)
    game.send(roomEvent(makeRoom({ roomId: 2, exits: MANY_EXITS })))
    const row = exitRow(page)
    await expect(row).toHaveAttribute('data-fade', 'end')
    const before = await rectOf(menuButton(page))
    expect(before.height).toBeGreaterThanOrEqual(TOUCH_SIZE)
    expect(before.width).toBeGreaterThanOrEqual(TOUCH_SIZE)
    await expect(menuButton(page)).toBeInViewport({ ratio: 1 })

    await row.evaluate((it) => it.scrollTo(it.scrollWidth, 0))
    await expect(row).toHaveAttribute('data-fade', 'start')

    expect(await rectOf(menuButton(page))).toEqual(before)
    const rowRect = await rectOf(row)
    expect(rowRect.x + rowRect.width).toBeLessThan(before.x)

    // 출구가 없어도, 방이 가려져도 같은 끝에 있다.
    for (const room of [
      makeRoom({ roomId: 3, exits: [] }),
      makeRoom({ roomId: 4, exits: [], obscured: 'dark' }),
    ]) {
      game.send(roomEvent(room))
      await expect(row).toHaveCount(0)
      const alone = await rectOf(menuButton(page))
      expect([alone.width, alone.height]).toEqual([before.width, before.height])
      if (viewport !== LANDSCAPE) expect(alone.x).toBe(before.x)
    }
    await expectNoPageOverflow(page, viewport.width)
  })
}

test('눕힌 휴대폰: 출구, `메뉴`, 추천이 한 줄에 있다', async ({ page }) => {
  await enterGame(page, 'normal', LANDSCAPE)
  const flee = await rectOf(page.getByRole('button', { name: '도망', exact: true }))
  const menu = await rectOf(menuButton(page))
  expect(menu.y).toBe(flee.y)
  expect((await rectOf(exitRow(page))).y).toBe(flee.y)
  expect(menu.x + menu.width).toBeLessThan(flee.x)
})

for (const [label, viewport, size] of [
  ['390px', PHONE, 'normal'],
  ['1080px', { width: 1080, height: 800 }, 'normal'],
  ['눕힌 휴대폰', LANDSCAPE, 'normal'],
] as const) {
  test(`${label}: 지도가 화면을 다 덮고, 뒤의 것은 읽히지도 눌리지도 않는다`, async ({ page }) => {
    await openMap(page, mapEvent(), size, viewport)
    expect(await rectOf(mapFrame(page))).toEqual({ x: 0, y: 0, ...viewport })
    expect(await uncoveredSpots(page)).toEqual([])
    await expectHereCentered(page)

    // 브라우저가 보조 기술에 알리는 것 가운데 누를 수 있는 것은 모두 지도 안에 있다.
    const cdp = await page.context().newCDPSession(page)
    const { nodes } = await cdp.send('Accessibility.getFullAXTree')
    const names = nodes
      .filter(
        (it) => !it.ignored && ['button', 'textbox', 'log'].includes(it.role?.value as string),
      )
      .map((it) => it.name?.value as string)
    expect(names).toEqual(['닫기', '목록', '축소', '확대'])

    await input(page).evaluate((it) => it.focus())
    await expect(input(page)).not.toBeFocused()
  })
}

/** 지도 안에서 손가락으로 누르는 것이 화면 안에 있고 44px 이상인지. */
async function expectReachable(page: Page) {
  const frame = mapFrame(page)
  for (const it of [...(await frame.getByRole('button').all()), frame.getByRole('combobox')]) {
    await expect(it).toBeInViewport({ ratio: 1 })
    expect((await rectOf(it)).height).toBeGreaterThanOrEqual(TOUCH_SIZE)
  }
}

test('320px 더 크게: 닫았을 때도 그림, 방 정보, 목록을 볼 때도 가로로 넘치지 않고 읽을 자리가 있다', async ({
  page,
}) => {
  const long = makeMapRoom({ longDesc: `${LONG}\n`.repeat(20) })
  const width = NARROW_PHONE.width
  const game = await enterGame(page, 'larger', NARROW_PHONE)
  await expectNoPageOverflow(page, width)
  await pickMenu(page, '지도')
  await answerMap(game, mapEvent({ rooms: [long], name: LONG }))
  await expect(mapFrame(page)).toBeVisible()
  await expectNoPageOverflow(page, width)
  await expectReachable(page)
  // 지역 이름이 여섯 자는 보인다. 글자는 20px이다.
  expect((await rectOf(mapFrame(page).getByRole('combobox'))).width).toBeGreaterThan(6 * 20 + 40)

  await roomTile(page, SQUARE).click()
  await expect(roomInfo(page)).toBeVisible()
  await expectNoPageOverflow(page, width)
  await expectReachable(page)
  // 제목 아래의 출구까지 스크롤하지 않고 보인다.
  await expect(roomInfo(page).getByRole('listitem').first()).toBeInViewport({ ratio: 1 })
  await expectShown(page, roomTile(page, SQUARE))

  await listToggle(page).click()
  await expectNoPageOverflow(page, width)
  await expectReachable(page)
  expect((await rectOf(roomList(page))).height).toBeGreaterThan(300)
})

test('390px: 방 패널에서 열어도 패널까지 덮고, Esc로 닫으면 패널이 그대로 있다', async ({
  page,
}) => {
  const game = await enterGame(page, 'normal', PHONE)
  await pickMenu(page, '방')
  await expect(page.getByRole('button', { name: '지도', exact: true })).toHaveCount(1)
  await expect(menuButton(page)).toBeHidden()
  await mapButton(page).click()
  await answerMap(game)
  await expect(mapFrame(page)).toBeFocused()
  expect(await uncoveredSpots(page)).toEqual([])

  await page.keyboard.press('Escape')
  await expect(mapFrame(page)).toHaveCount(0)
  await expect(page.getByRole('group', { name: '방', exact: true })).toBeVisible()
  await expect(mapButton(page)).toBeFocused()
})

test('폭이 1080px을 넘나들어도 초점이 지도나 보이는 `지도`, `메뉴`에 남는다', async ({ page }) => {
  const wide = { width: 1081, height: 800 }
  const narrow = { width: 1080, height: 800 }
  await openMap(page, mapEvent(), 'normal', wide)
  const log = await rectOf(mapFrame(page))
  expect(log.width).toBeLessThan(wide.width)
  await input(page).focus()

  await page.setViewportSize(narrow)
  await expect(mapFrame(page)).toBeFocused()
  expect(await uncoveredSpots(page)).toEqual([])
  await page.keyboard.press('Escape')
  await expect(menuButton(page)).toBeFocused()
  await expect(page.getByRole('button', { name: '지도', exact: true })).toHaveCount(0)

  await page.setViewportSize(wide)
  await expect(page.getByRole('region', { name: '방', exact: true }).locator(':focus')).toHaveText(
    '지도',
  )
  await page.setViewportSize(narrow)
  await expect(page.getByRole('group', { name: '이동' }).locator(':focus')).toHaveText('메뉴')
})

test('화면 키보드가 올라온 채 명령으로 열고 키보드가 내려가면, 지금 있는 방이 다시 가운데 온다', async ({
  page,
}) => {
  const game = await enterGame(page, 'normal', PHONE_KEYBOARD)
  await input(page).fill('지도')
  await input(page).press('Enter')
  await answerMap(game)
  await expect(mapFrame(page)).toBeFocused()
  expect(await rectOf(mapFrame(page))).toEqual({ x: 0, y: 0, ...PHONE_KEYBOARD })
  await expectReachable(page)

  await page.setViewportSize(PHONE)
  await expect(async () => {
    await expectHereCentered(page)
  }).toPass({ timeout: 3000 })
  expect(await page.evaluate(() => visualViewport?.height)).toBe(PHONE.height)

  await closeButton(page).click()
  await expect(input(page)).toBeFocused()
})

test('눕힌 휴대폰: 방 정보는 옆에 나와 그림의 높이가 그대로다', async ({ page }) => {
  await openMap(page, mapEvent(), 'normal', LANDSCAPE)
  await expectReachable(page)
  const { height } = await rectOf(picture(page))
  await roomTile(page, SQUARE).click()
  await expect(roomInfo(page)).toBeVisible()
  expect((await rectOf(picture(page))).height).toBe(height)
  await expectShown(page, roomTile(page, SQUARE))
})

for (const [label, viewport, size, insets] of [
  ['세운 휴대폰', PHONE, 'normal', { top: 47, right: 0, bottom: 34, left: 0 }],
  ['눕힌 휴대폰', LANDSCAPE, 'larger', { top: 0, right: 47, bottom: 21, left: 47 }],
] as const satisfies readonly (readonly [string, object, TextSize, object])[]) {
  test(`${label}: 지도의 내용은 안전 영역 안에 있고 바탕은 화면을 다 덮는다`, async ({ page }) => {
    await openMap(page, mapEvent({ rooms: manyRooms() }, 100), size, viewport)
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets })
    const expectInside = async (it: ReturnType<typeof picture>) => {
      const { x, y, width, height } = await rectOf(it)
      expect(x).toBeGreaterThanOrEqual(insets.left)
      expect(y).toBeGreaterThanOrEqual(insets.top)
      expect(x + width).toBeLessThanOrEqual(viewport.width - insets.right)
      expect(y + height).toBeLessThanOrEqual(viewport.height - insets.bottom)
    }
    // 바뀐 값은 다음 프레임에 놓인다.
    await expect(async () => expectInside(picture(page))).toPass({ timeout: 3000 })
    await expectInside(closeButton(page))
    await listToggle(page).click()
    await expectInside(roomList(page))
    expect(await rectOf(mapFrame(page))).toEqual({ x: 0, y: 0, ...viewport })
  })
}

test('높이 700px 이하에서 글을 쓰는 동안에는 출구와 `메뉴`가 자리를 내준다', async ({ page }) => {
  const game = await enterGame(page, 'normal', { width: 390, height: 700 })
  await expect(menuButton(page)).toBeVisible()
  game.send({ type: 'mail:composing', recipient: '나래' })
  await expect(page.getByRole('textbox', { name: '내용' })).toBeFocused()
  await expect(menuButton(page)).toBeHidden()

  // 더 높으면 흐린 채 남지만 누를 수 없다.
  await page.setViewportSize({ width: 390, height: 701 })
  await expect(menuButton(page)).toBeVisible()
  expect(await menuButton(page).evaluate((it) => it.closest('[inert]') !== null)).toBe(true)
})

test.describe('손가락', () => {
  test.use({ hasTouch: true })

  const openLine = (page: Page) => page.getByRole('button', { name: '입력', exact: true })

  /** 입력줄을 열어 `지도`를 치고, 답이 오기 전에 할 일을 한 뒤 답한다. */
  async function openByCommand(page: Page, beforeAnswer: () => Promise<void>) {
    const game = await enterGame(page, 'normal', PHONE)
    await openLine(page).tap()
    await input(page).fill('지도')
    await input(page).press('Enter')
    await beforeAnswer()
    await answerMap(game)
    await expect(mapFrame(page)).toBeFocused()
  }

  for (const [how, close] of [
    ['닫기', (page: Page) => closeButton(page).tap()],
    ['Esc', (page: Page) => page.keyboard.press('Escape')],
  ] as const) {
    test(`버튼 상태에서 명령으로 연 지도를 ${how}로 닫으면 초점이 \`입력\`에 있고 입력줄은 열리지 않는다`, async ({
      page,
    }) => {
      await openByCommand(page, async () => {
        // `입력`의 자리에 온 버튼이라 바로 두드리면 두 번째 탭으로 본다.
        await page.waitForTimeout(RAPID_PRESS_MS + 100)
        await page.getByRole('button', { name: '닫기', exact: true }).tap()
        await expect(openLine(page)).toBeFocused()
      })
      await close(page)
      await expect(mapFrame(page)).toHaveCount(0)
      await expect(openLine(page)).toBeFocused()
      await expect(input(page)).toHaveCount(0)
    })

    test(`입력 상태에서 명령으로 연 지도를 ${how}로 닫으면 초점이 입력란에 있다`, async ({
      page,
    }) => {
      await openByCommand(page, async () => {})
      await close(page)
      await expect(mapFrame(page)).toHaveCount(0)
      await expect(input(page)).toBeFocused()
    })
  }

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
    // 조금만 벌리면 막지 않아도 브라우저가 페이지를 키우지 않아, 막았는지 알 수 없다.
    await touch('touchStart', 80)
    for (const gap of [90, 100, 110, 120]) await touch('touchMove', gap)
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
