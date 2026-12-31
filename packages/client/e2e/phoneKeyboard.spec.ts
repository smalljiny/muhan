import { expect, test, type Browser, type Locator, type Page } from '@playwright/test'
import type { ServerEvent } from 'shared/protocol'

import { RAPID_PRESS_MS } from '../src/components/pressOnce'
import type { TextSize } from '../src/components/textSizeStorage'
import { makeCreatures, makeRoom, roomEvent } from '../src/test/roomFixtures.testutil'
import { makeStats, statsEvent } from '../src/test/statsFixtures.testutil'
import { brokenText } from './brokenText'
import { serveGame } from './fakeGameServer'
import { centerOf } from './regionMapScreen'
import { DESKTOP, expectPressable, menuButton, rectOf, saveTextSize } from './screenFit'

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

const PHONES = [
  { width: 390, height: 664 },
  { width: 320, height: 568 },
  { width: 844, height: 390 },
]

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
async function pressTwice(page: Page, spot: Readonly<{ x: number; y: number }>): Promise<void> {
  for (let press = 0; press < 2; press += 1) {
    await page.evaluate(({ x, y }) => {
      const click = new MouseEvent('click', {
        bubbles: true,
        cancelable: true,
        detail: 1,
        clientX: x,
        clientY: y,
      })
      document.elementFromPoint(x, y)?.dispatchEvent(click)
    }, spot)
  }
}

for (const viewport of PHONES) {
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
    await pressTwice(page, await centerOf(close))
    await expect(input).toBeFocused()
    await close.click()
    await pressTwice(page, await centerOf(open))
    await expect(open).toBeFocused()
    expect(frames).toHaveLength(before)

    await open.click()
    await pressTwice(page, await centerOf(buttonOf(page, `${NAME}에게 이야기`)))
    await expect(input).toHaveValue('')
    await expect
      .poll(() => frames.slice(before))
      .toEqual([{ type: 'chat:tell', target: NAME, text: '안녕.' }])
  })
}

/** 바뀐 버튼을 읽고 누르는 만큼 쉰다. 바로 두드리면 연타로 본다. */
const pause = (page: Page) => page.waitForTimeout(RAPID_PRESS_MS + 100)

test('키보드를 열지 않고 이동하고, 골라서 공격하고, 줍고, 도망친다', async ({ page }) => {
  const { frames } = await enter(page, { width: 390, height: 664 })
  const before = frames.length
  const steps = [
    [['동'], { type: 'world:move', direction: '동' }],
    [['들쥐', '공격'], { type: 'combat:attack', target: '들쥐' }],
    [['단검', '주워'], { type: 'item:get', target: '단검' }],
    [['도망'], { type: 'combat:flee' }],
  ] as const

  for (const [index, [names, frame]] of steps.entries()) {
    for (const name of names) {
      await pause(page)
      await buttonOf(page, name).tap()
      await expect(commandInput(page)).toHaveCount(0)
      // 이름을 누른 동안에만 고른 말이 있다.
      const picked = buttonOf(page, `${names[0]} 지우기`)
      await expect(picked).toHaveCount(name === names.at(-1) ? 0 : 1)
    }
    await expect.poll(() => frames.slice(before + index)).toEqual([frame])
  }
})

test('긴 고른 말은 10em에서 줄이고 지우는 표시를 남긴다', async ({ page }) => {
  await enter(page, { width: 390, height: 664 })
  await buttonOf(page, '입력').tap()
  const long = `${NAME} 오늘 저녁에 광장에서 만나 함께 사냥을 가자`
  await commandInput(page).fill(long)
  await pause(page)
  await buttonOf(page, '닫기').tap()

  const picked = buttonOf(page, `${long} 지우기`)
  await expectTouchable(picked)
  const { x, width } = await rectOf(picked)
  const em = await picked.evaluate((it) => parseFloat(getComputedStyle(it).fontSize))
  expect(width).toBeCloseTo(10 * em, 0)
  const mark = await rectOf(picked.getByText('✕', { exact: true }))
  expect(mark.x + mark.width).toBeLessThanOrEqual(x + width)
  expect(await brokenText(page.locator('body'))).toEqual([])
})

for (const viewport of PHONES) {
  test(`${viewport.width}×${viewport.height}: 고른 말을 두 번 두드려도 그 자리에 온 버튼이 명령을 보내지 않는다`, async ({
    page,
  }) => {
    const { frames } = await enter(page, viewport)
    const before = frames.length
    await buttonOf(page, '들쥐').tap()
    const picked = buttonOf(page, '들쥐 지우기')
    const [bar, word] = [
      await rectOf(page.getByRole('group', { name: '이어 쓸 말' })),
      await rectOf(picked),
    ]
    // 320px에서는 고른 말이 줄 끝에 걸쳐 앞쪽만 보인다.
    const right = Math.min(word.x + word.width, bar.x + bar.width)
    const spot = { x: (word.x + right) / 2, y: word.y + word.height / 2 }

    await pressTwice(page, spot)
    await expect(picked).toHaveCount(0)
    expect(frames).toHaveLength(before)

    // 둘째 누름이 빗나간 것이 아니라 막힌 것임을, 쉬었다가 같은 자리를 눌러 확인한다.
    await pause(page)
    await page.touchscreen.tap(spot.x, spot.y)
    await expect.poll(() => frames.slice(before)).toHaveLength(1)
  })
}

for (const viewport of [
  { width: 390, height: 664 },
  { width: 844, height: 390 },
]) {
  test(`${viewport.width}×${viewport.height}: 긴 이름을 두 번 두드려도 그 자리에 온 공격이 나가지 않는다`, async ({
    page,
  }) => {
    const { frames, send } = await enter(page, viewport)
    const before = frames.length
    const guard = '무림맹문지기대장'
    send(roomEvent(makeRoom({ creatures: makeCreatures([guard]) })))
    const name = await rectOf(buttonOf(page, guard))
    await buttonOf(page, guard).tap()
    const attack = await rectOf(buttonOf(page, '공격'))
    await pause(page)
    await buttonOf(page, `${guard} 지우기`).tap()
    await pause(page)

    // 이름의 자리 가운데 `공격`이 오는 곳을 두드린다.
    const left = Math.max(name.x, attack.x)
    const right = Math.min(name.x + name.width, attack.x + attack.width)
    expect(right).toBeGreaterThan(left)
    const spot = { x: (left + right) / 2, y: name.y + name.height / 2 }
    await pressTwice(page, spot)
    await expect(buttonOf(page, `${guard} 지우기`)).toHaveCount(1)
    expect(frames).toHaveLength(before)

    // 쉬었다가 누르면 나간다.
    await pause(page)
    await page.touchscreen.tap(spot.x, spot.y)
    await expect
      .poll(() => frames.slice(before))
      .toEqual([{ type: 'combat:attack', target: guard }])
  })
}

/** 답이 `예`이면 `family:leave`를 보내고 끝나는 한 줄 대화. */
const DIALOG: ServerEvent = { type: 'family:composing', step: 'leave' }

for (const viewport of PHONES) {
  test(`${viewport.width}×${viewport.height}: 한 줄 대화의 입력란을 두드리면 닫기가 화면 안에 있고, 닫기를 두 번 두드려도 답이 나가지 않는다`, async ({
    page,
  }) => {
    const { frames, send } = await enter(page, viewport)
    send(DIALOG)
    const input = commandInput(page)
    for (const target of [buttonOf(page, '도망'), menuButton(page)]) await expectTouchable(target)
    await expect(input).toBeInViewport({ ratio: 1 })
    await expect(input).not.toBeFocused()
    await expect(buttonOf(page, '입력')).toHaveCount(0)
    const before = frames.length

    await input.tap()
    await expect(input).toBeFocused()
    const close = buttonOf(page, '닫기')
    for (const target of [buttonOf(page, '보내기'), close]) await expectTouchable(target)
    await expect(buttonOf(page, '도망')).toHaveCount(0)
    expect((await rectOf(input)).width).toBeGreaterThanOrEqual(80)
    expect(await brokenText(page.locator('body'))).toEqual([])

    await input.fill('예')
    await pause(page)
    const spot = await centerOf(close)
    await pressTwice(page, spot)
    await expect(menuButton(page)).toBeFocused()
    await expect(input).toHaveValue('예')
    expect(frames).toHaveLength(before)

    // 둘째 누름이 막힌 것임을, 쉬었다가 같은 자리를 눌러 확인한다.
    await pause(page)
    await page.touchscreen.tap(spot.x, spot.y)
    await expect.poll(() => frames.slice(before)).toEqual([{ type: 'family:leave' }])
    await expect(input).toHaveCount(0)
    await expectTouchable(buttonOf(page, '입력'))
  })
}

test('초점이 있던 입력, 입력란, 보내기가 사라지면 그 자리를 대신하는 것에 초점이 있다', async ({
  page,
}) => {
  const phone = { width: 390, height: 664 }
  const { send } = await enter(page, phone)
  const input = commandInput(page)
  const open = buttonOf(page, '입력')
  await open.focus()
  await page.setViewportSize(DESKTOP)
  await expect(input).toBeFocused()
  await page.setViewportSize(phone)
  await expect(open).toBeFocused()

  send(DIALOG)
  await expect(menuButton(page)).toBeFocused()
  await expect(input).toBeVisible()

  await page.setViewportSize(DESKTOP)
  // 넓은 배치를 그리기 전에 초점을 주면 입력 상태가 된다.
  await expect(menuButton(page)).toHaveCount(0)
  await input.focus()
  await page.setViewportSize(phone)
  await expect(menuButton(page)).toBeFocused()

  await input.tap()
  await input.fill('예')
  await buttonOf(page, '닫기').tap()
  await pause(page)
  await buttonOf(page, '보내기').tap()
  await expect(input).toHaveCount(0)
  await expect(open).toBeFocused()
})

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

/** 바뀐 화면을 다음 프레임까지 그려, 보이는 높이의 변화를 페이지가 알게 한다. */
const nextFrame = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((done) => {
        requestAnimationFrame(() => requestAnimationFrame(() => done()))
      }),
  )

for (const [name, prepare, resize] of [
  [
    '레이아웃도 줄어드는 브라우저',
    async () => {},
    (page: Page, height: number) => page.setViewportSize({ width: 390, height }),
  ],
  [
    '보이는 높이만 줄어드는 브라우저',
    fakeVisualViewport,
    (page: Page, height: number) => showArea(page, { height, offsetTop: 0 }),
  ],
] as const) {
  test(`${name}: 키보드가 내려가면 쓰던 글을 두고 버튼 두 줄로 돌아온다`, async ({ page }) => {
    await prepare(page)
    const { frames } = await enter(page, { width: 390, height: 664 })
    const before = frames.length
    const input = commandInput(page)
    await buttonOf(page, '입력').tap()
    await input.fill('다들 안녕')

    await resize(page, 450)
    await nextFrame(page)
    await expect(input).toBeFocused()
    await expect(buttonOf(page, '도망')).toHaveCount(0)

    await resize(page, 664)
    await expect(input).toHaveCount(0)
    for (const label of ['도망', '입력']) await expectTouchable(buttonOf(page, label))
    await expect(menuButton(page)).toBeInViewport({ ratio: 1 })
    await expect(buttonOf(page, '다들 안녕 지우기')).toBeVisible()
    await expect(buttonOf(page, '입력')).toBeFocused()
    expect(frames).toHaveLength(before)
  })
}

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
