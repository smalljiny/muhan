import { expect, test, type Browser, type Locator, type Page } from '@playwright/test'
import type { ServerEvent } from 'shared/protocol'

import type { TextSize } from '../src/components/textSizeStorage'
import { makeRoom, roomEvent } from '../src/test/roomFixtures.testutil'
import { makeStats, statsEvent } from '../src/test/statsFixtures.testutil'
import { brokenText } from './brokenText'
import { serveGame } from './fakeGameServer'
import { centerOf } from './regionMapScreen'
import { expectPressable, menuButton, rectOf, saveTextSize } from './screenFit'

// 휴대폰의 입력줄 여닫기와 화면 키보드 e2e — 버튼이 어디에 있고 눌리는지, 이어 두드린 손가락이 무엇에 떨어지는지,
// 무엇이 보이는 화면 안에 있는지는 jsdom이 모른다. Chromium에는 화면 키보드가 없어 가짜 visualViewport로 보이는
// 높이만 줄인다. 게임 소켓은 가짜 서버다.

const PHONE = { width: 390, height: 844 }
const KEYBOARD = { height: 450, offsetTop: 120 }

const MIN_TOUCH = 44
/** 추천 줄에서 가려진 버튼이 있는 끝을 흐리는 폭. */
const FADE_PX = 24
const NAME = '제갈공명이'

const ENTRY: readonly ServerEvent[] = [
  { type: 'session:entered', characterId: 'c1' },
  roomEvent(
    makeRoom({
      exits: ['동', '북', '휴게실'],
      occupants: [
        { characterId: 'c1', name: '용사' },
        { characterId: 'c2', name: NAME },
      ],
    }),
  ),
  statsEvent(makeStats({ gold: 50 })),
]

test.use({ hasTouch: true })

type Viewport = Readonly<{ width: number; height: number }>

const buttonOf = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const commandInput = (page: Page) => page.getByRole('textbox', { name: '명령' })

async function enter(page: Page, viewport: Viewport, size: TextSize = 'normal') {
  await saveTextSize(page, size)
  const server = await serveGame(page, ENTRY)
  await page.setViewportSize(viewport)
  await page.goto('/')
  await expect(buttonOf(page, '도망')).toBeEnabled()
  await page.evaluate(() => document.fonts.ready)
  return server
}

/** 손가락으로 누를 만큼 크고 화면 안에서 실제로 눌린다. */
async function expectTouchable(target: Locator): Promise<void> {
  await expect(target).toBeInViewport({ ratio: 1 })
  await expectPressable(target)
  const { width, height } = await rectOf(target)
  expect(width).toBeGreaterThanOrEqual(MIN_TOUCH)
  expect(height).toBeGreaterThanOrEqual(MIN_TOUCH)
}

/**
 * 같은 자리를 두 번 이어 누른다. Chromium은 이어 두드린 탭의 detail을 늘려 버튼이 가리지만, 휴대폰은 탭마다 1일 수 있어
 * 그 자리에 온 것에 detail이 1인 click을 직접 보낸다.
 */
async function pressTwice(page: Page, target: Locator): Promise<void> {
  const spot = await centerOf(target)
  for (let press = 0; press < 2; press += 1) {
    await page.evaluate(({ x, y }) => {
      const click = new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 })
      document.elementFromPoint(x, y)?.dispatchEvent(click)
    }, spot)
  }
}

for (const viewport of [
  { width: 390, height: 664 },
  { width: 320, height: 568 },
  { width: 844, height: 390 },
]) {
  for (const [sizeName, size] of [
    ['보통', 'normal'],
    ['더 크게', 'larger'],
  ] as const) {
    test(`${viewport.width}×${viewport.height}, ${sizeName}: 도망, 메뉴, 입력이 함께 보이고, 열면 입력란과 버튼이 들어간다`, async ({
      page,
    }) => {
      await enter(page, viewport, size)
      const flee = buttonOf(page, '도망')
      const open = buttonOf(page, '입력')
      for (const target of [flee, menuButton(page), open]) await expectTouchable(target)
      await expect(commandInput(page)).toHaveCount(0)
      const [bar, fled, opened] = [
        await rectOf(page.getByRole('group', { name: '이어 쓸 말' })),
        await rectOf(flee),
        await rectOf(open),
      ]
      expect(fled.x + fled.width).toBeLessThanOrEqual(bar.x + bar.width - FADE_PX)
      expect(opened.x).toBeGreaterThanOrEqual(bar.x + bar.width)

      await open.tap()
      const input = commandInput(page)
      await expect(input).toBeFocused()
      await input.fill(`${NAME} 안녕.`)
      for (const name of [`${NAME}에게 이야기`, '말하기', '닫기']) {
        await expectTouchable(buttonOf(page, name))
      }
      await expect(input).toBeInViewport({ ratio: 1 })
      expect((await rectOf(input)).width).toBeGreaterThanOrEqual(80)
      expect(await brokenText(page.locator('body'))).toEqual([])
      await expect(input).toBeFocused()
    })
  }
}

test('입력을 두 번 두드려도 입력란이 초점을 잃지 않는다', async ({ page }) => {
  await enter(page, { width: 390, height: 664 })
  const { x, y } = await centerOf(buttonOf(page, '입력'))
  for (let tap = 0; tap < 2; tap += 1) await page.touchscreen.tap(x, y)
  await expect(buttonOf(page, '닫기')).toBeVisible()
  await expect(commandInput(page)).toBeFocused()
})

test('입력줄을 감춘 만큼 로그가 높아진다', async ({ page, browser }, testInfo) => {
  const viewport = { width: 390, height: 664 }
  const heightOf = async (it: Page) => (await rectOf(it.getByRole('log', { name: '기록' }))).height
  await enter(page, viewport)
  const touch = await heightOf(page)
  const mouse = await withoutTouch(browser, testInfo.project.use.baseURL, async (other) => {
    await enter(other, viewport)
    await expect(commandInput(other)).toBeVisible()
    return heightOf(other)
  })
  testInfo.annotations.push({ type: '로그 높이', description: `손가락 ${touch}, 마우스 ${mouse}` })
  expect(touch - mouse).toBeGreaterThanOrEqual(50)
})

/** 폭은 같고 주된 입력이 마우스인 화면. 배치는 입력줄을 여닫기 전과 같다. */
async function withoutTouch<T>(
  browser: Browser,
  baseURL: string | undefined,
  run: (page: Page) => Promise<T>,
): Promise<T> {
  const context = await browser.newContext({ hasTouch: false, baseURL })
  try {
    return await run(await context.newPage())
  } finally {
    await context.close()
  }
}

for (const viewport of [
  { width: 390, height: 664 },
  { width: 844, height: 390 },
]) {
  test(`${viewport.width}×${viewport.height}: 줄이 바뀌는 버튼을 두 번 두드려도 둘째 탭이 명령을 보내지 않는다`, async ({
    page,
  }) => {
    const { frames } = await enter(page, viewport)
    const [open, close] = [buttonOf(page, '입력'), buttonOf(page, '닫기')]
    const input = commandInput(page)
    await open.tap()
    await input.fill(`${NAME} 안녕.`)
    const before = frames.length

    // 둘째 탭은 같은 자리에 온 반대쪽 버튼에 떨어져 제자리로 돌아온다.
    await pressTwice(page, close)
    await expect(input).toBeFocused()
    await close.click()
    await pressTwice(page, open)
    await expect(open).toBeFocused()
    expect(frames).toHaveLength(before)

    await open.click()
    await pressTwice(page, buttonOf(page, `${NAME}에게 이야기`))
    await expect(input).toHaveValue('')
    await expect
      .poll(() => frames.slice(before))
      .toEqual([{ type: 'chat:tell', target: NAME, text: '안녕.' }])
  })
}

/** 처음에는 레이아웃 전체가 보이는 가짜 visualViewport를 넣는다. */
const fakeVisualViewport = (page: Page) =>
  page.addInitScript(() => {
    const viewport = Object.assign(new EventTarget(), {
      width: innerWidth,
      height: innerHeight,
      offsetTop: 0,
      scale: 1,
    })
    Object.defineProperty(window, 'visualViewport', { value: viewport })
  })

const showArea = (page: Page, area: { readonly height: number; readonly offsetTop: number }) =>
  page.evaluate((next) => {
    if (visualViewport === null) throw new Error('visualViewport가 없다')
    Object.assign(visualViewport, next)
    visualViewport.dispatchEvent(new Event('resize'))
  }, area)

test('보이는 높이만 줄면 머리글과 입력줄이 그 안에 있고, 돌아오면 화면 전체를 쓴다', async ({
  page,
}) => {
  await fakeVisualViewport(page)
  await enter(page, PHONE)

  const app = page.locator('#app > div')
  const wholeScreen = { x: 0, y: 0, ...PHONE }
  const input = commandInput(page)
  await buttonOf(page, '입력').tap()
  await expect(input).toBeFocused()
  expect(await rectOf(app)).toEqual(wholeScreen)

  await showArea(page, KEYBOARD)
  const [top, bottom] = [KEYBOARD.offsetTop, KEYBOARD.offsetTop + KEYBOARD.height]
  await expect.poll(() => rectOf(app)).toEqual({ x: 0, y: top, width: 390, height: 450 })
  const vitals = page.getByRole('group', { name: '체력과 도력' })
  // 입력란을 담은 상자. `보내기`도 이 안에 있다.
  const box = input.locator('..')
  for (const part of [vitals, box]) {
    const { y, height } = await rectOf(part)
    expect(y).toBeGreaterThanOrEqual(top)
    expect(y + height).toBeLessThanOrEqual(bottom)
  }
  await expect(input).toBeFocused()

  // iOS 26처럼 키보드가 내려간 뒤에도 offsetTop이 남는다.
  await showArea(page, { ...KEYBOARD, height: PHONE.height })
  await expect.poll(() => rectOf(app)).toEqual(wholeScreen)
})
