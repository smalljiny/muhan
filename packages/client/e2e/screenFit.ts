import { expect, type Locator, type Page } from '@playwright/test'

import type { TextSize } from '../src/components/textSizeStorage'
import { brokenText } from './brokenText'

// 진입 전 화면이 가로로 넘치지 않고 누를 만큼 큰지 보는 e2e 검사.

export const DESKTOP = { width: 1440, height: 900 }
const PHONE = { width: 360, height: 800 }
const NARROW_PHONE = { width: 320, height: 640 }
const MIN_TOUCH_HEIGHT = 44

/** 볼 화면의 이름, 크기, 글자 크기 설정. */
export const SCREENS = [
  ['1440px, 보통', DESKTOP, 'normal'],
  ['360px, 보통', PHONE, 'normal'],
  ['360px, 더 크게', PHONE, 'larger'],
  ['320px, 더 크게', NARROW_PHONE, 'larger'],
] as const
export type Screen = (typeof SCREENS)[number]

/** 페이지를 열기 전에 글자 크기 설정을 저장해 둔다. */
export const saveTextSize = (page: Page, size: TextSize) =>
  page.addInitScript((value) => localStorage.setItem('muhan:textSize:v1', value), size)

export async function rectOf(locator: Locator) {
  const rect = await locator.boundingBox()
  if (rect === null) throw new Error('보이지 않는 요소다')
  return rect
}

export async function setScreen(page: Page, [, viewport, size]: Screen): Promise<void> {
  await saveTextSize(page, size)
  await page.setViewportSize(viewport)
}

/** targets는 손가락으로 누르는 것이다. 넓은 화면에서는 높이를 보지 않는다. */
export async function expectFits(page: Page, [, viewport]: Screen, targets: Locator) {
  expect(await brokenText(page.locator('body'))).toEqual([])
  const main = page.getByRole('main')
  expect(await main.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
  if (viewport === DESKTOP) return
  for (const it of await targets.all()) {
    expect((await it.boundingBox())?.height).toBeGreaterThanOrEqual(MIN_TOUCH_HEIGHT)
  }
}
