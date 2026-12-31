import { expect, type Locator, type Page } from '@playwright/test'

import { RAPID_PRESS_MS } from '../src/components/pressOnce'
import { expectPressable, rectOf } from './screenFit'

// 손가락으로 쓰는 화면의 e2e가 함께 쓰는 도우미. 누를 만큼 큰지 보고, 같은 자리를 이어 누르고, 연타로 보지 않게 쉰다.

const MIN_TOUCH = 44
/** 추천 줄에서 가려진 버튼이 있는 끝을 흐리는 폭. */
export const FADE_PX = 24

/** 바뀐 버튼을 읽고 누르는 만큼 쉰다. 바로 두드리면 연타로 본다. */
export const pause = (page: Page) => page.waitForTimeout(RAPID_PRESS_MS + 100)

/** 손가락으로 누를 만큼 크고 화면 안에서 실제로 눌린다. */
export async function expectTouchable(target: Locator): Promise<void> {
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
export async function pressTwice(
  page: Page,
  spot: Readonly<{ x: number; y: number }>,
): Promise<void> {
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
