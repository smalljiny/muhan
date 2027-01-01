import { expect, type Locator, type Page } from '@playwright/test'

import type { TextSize } from '../src/components/textSizeStorage'
import { brokenText } from './brokenText'

// 화면이 가로로 넘치지 않고 누를 만큼 큰지 보는 e2e 검사와, 여러 스펙이 함께 쓰는 화면 조작.

export const DESKTOP = { width: 1440, height: 900 }
const PHONE = { width: 360, height: 800 }
export const NARROW_PHONE = { width: 320, height: 640 }
export const MIN_TOUCH_HEIGHT = 44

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

/** 디자인 토큰의 값을 계산된 색과 같은 모양으로 읽는다. */
export const tokenColor = (page: Page, token: string) =>
  page.evaluate((name) => {
    const probe = document.body.appendChild(document.createElement('i'))
    probe.style.color = `var(${name})`
    const { color } = getComputedStyle(probe)
    probe.remove()
    return color
  }, token)

/** 스크롤해 화면 안에 다 들어오고, 가운데와 네 귀퉁이를 짚으면 그것이 맨 위이며, 실제로 눌린다. */
export async function expectPressable(target: Locator): Promise<void> {
  await target.scrollIntoViewIfNeeded()
  await expect(target).toBeInViewport({ ratio: 1 })
  const missed = await target.evaluate((it) => {
    const { left, top, right, bottom } = it.getBoundingClientRect()
    const spots = [
      [(left + right) / 2, (top + bottom) / 2],
      [left + 2, top + 2],
      [right - 2, top + 2],
      [left + 2, bottom - 2],
      [right - 2, bottom - 2],
    ] as const
    return spots.filter(([x, y]) => document.elementFromPoint(x, y)?.closest('button') !== it)
  })
  expect(missed).toEqual([])
  await target.click({ trial: true })
}

/** 좁은 화면의 `메뉴` 버튼. 열린 동안에는 이름이 `닫기`이고, 감춰진 동안에도 찾는다. */
export const menuButton = (page: Page) =>
  page.locator('[aria-label="이동"] button').filter({ hasText: /^(메뉴|닫기)$/ })

/** 닫힌 메뉴를 열어 묶음을 돌려준다. 추천 줄에도 `소지품`과 `도움말`이 있어 버튼은 묶음 안에서 찾는다. */
export async function openMenu(page: Page): Promise<Locator> {
  await page.getByRole('button', { name: '메뉴', exact: true }).click()
  const group = page.getByRole('group', { name: '메뉴', exact: true })
  await expect(group).toBeVisible()
  return group
}

/** 좁은 화면의 메뉴에서 버튼 하나를 고른다. */
export async function pickMenu(page: Page, name: string): Promise<void> {
  const group = await openMenu(page)
  await group.getByRole('button', { name, exact: true }).click()
}

/** 진입한 뒤 좁은 화면에서 메뉴를 거쳐 `설정` 패널을 연다. */
export async function openSettings(page: Page): Promise<Locator> {
  await pickMenu(page, '설정')
  const panel = page.locator('#settings-panel')
  await expect(panel).toBeFocused()
  return panel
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
