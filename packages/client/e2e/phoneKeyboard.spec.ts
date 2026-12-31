import { expect, test, type Page } from '@playwright/test'
import type { ServerEvent } from 'shared/protocol'

import { makeRoom, roomEvent } from '../src/test/roomFixtures.testutil'
import { makeStats, statsEvent } from '../src/test/statsFixtures.testutil'
import { serveGame } from './fakeGameServer'
import { rectOf } from './screenFit'

// 휴대폰의 화면 키보드 e2e — 무엇이 보이는 화면 안에 있는지는 jsdom이 모른다. Chromium에는 화면 키보드가 없어 가짜
// visualViewport로 보이는 높이만 줄인다. 게임 소켓은 가짜 서버다.

const PHONE = { width: 390, height: 844 }
const KEYBOARD = { height: 450, offsetTop: 120 }

const ENTRY: readonly ServerEvent[] = [
  { type: 'session:entered', characterId: 'c1' },
  roomEvent(makeRoom({ exits: ['동', '북', '휴게실'] })),
  statsEvent(makeStats({ gold: 50 })),
]

test.use({ hasTouch: true })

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
  await serveGame(page, ENTRY)
  await page.setViewportSize(PHONE)
  await page.goto('/')
  await expect(page.getByRole('button', { name: '도망', exact: true })).toBeEnabled()
  await page.evaluate(() => document.fonts.ready)

  const app = page.locator('#app > div')
  const wholeScreen = { x: 0, y: 0, ...PHONE }
  const input = page.getByRole('textbox', { name: '명령' })
  await input.focus()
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
