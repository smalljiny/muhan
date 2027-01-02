import { expect, test, type Page } from '@playwright/test'

import { menuButton, pickMenu } from './screenFit'
import { enterAsSeedCharacter, loginWithDevCookie } from './session'

// 화면 크기별 배치 e2e — jsdom에는 레이아웃이 없어 단위 테스트가 볼 수 없는 것(넘침, 화면 안에 있는지, 실제 초점)을 본다.
// 사전 조건은 transport.spec.ts와 같다(compose 스택이 떠 있음).

const DESKTOP = { width: 1440, height: 900 }
const PHONE = { width: 390, height: 844 }
const MIN_TOUCH_HEIGHT = 44

/** 페이지가 보내는 모든 요청과 웹소켓의 주소를 모은다. 앱을 열기 전에 부른다. */
function collectRequestUrls(page: Page): readonly URL[] {
  const urls: URL[] = []
  page.on('request', (request) => urls.push(new URL(request.url())))
  page.on('websocket', (socket) => urls.push(new URL(socket.url())))
  return urls
}

/** 앱의 호스트가 아닌 곳으로 나간 주소. data:와 blob:은 네트워크로 나가지 않는다. */
function externalUrls(page: Page, urls: readonly URL[]): readonly string[] {
  const { host } = new URL(page.url())
  return urls
    .filter(({ protocol }) => protocol !== 'data:' && protocol !== 'blob:')
    .filter((url) => url.host !== host || !['http:', 'ws:'].includes(url.protocol))
    .map((url) => url.href)
}

/** 앱의 틀은 넘친 것을 잘라 내고 로그와 패널은 안에서 스크롤하므로 모두 잰다. */
async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const overflow = await page.evaluate(() =>
    [
      document.documentElement,
      ...document.querySelectorAll('#app > *, main, [role="log"], #self-panel, #room-panel'),
    ].map((element) => element.scrollWidth - element.clientWidth),
  )
  expect(overflow.length).toBeGreaterThan(2)
  expect(Math.max(...overflow)).toBeLessThanOrEqual(0)
}

/** 보이는 버튼 가운데 손가락으로 누르기에 낮은 것의 이름. */
function lowButtons(page: Page): Promise<string[]> {
  return page.evaluate(
    (minHeight) =>
      [...document.querySelectorAll('button')]
        .filter((button) => button.getClientRects().length > 0)
        .filter((button) => button.getBoundingClientRect().height < minHeight)
        .map((button) => button.textContent),
    MIN_TOUCH_HEIGHT,
  )
}

for (const [name, viewport] of [
  ['넓은 화면', DESKTOP],
  ['좁은 화면', PHONE],
] as const) {
  test(`${name}: 가로로 넘치지 않고 명령 입력란이 화면 안에 있으며 외부로 요청하지 않는다`, async ({
    page,
  }) => {
    const urls = collectRequestUrls(page)
    await page.setViewportSize(viewport)
    await loginWithDevCookie(page)
    await enterAsSeedCharacter(page)

    await expect(page.getByRole('log', { name: '기록' })).toBeInViewport()
    await expect(page.getByRole('textbox', { name: '명령' })).toBeInViewport({ ratio: 1 })
    await expectNoHorizontalOverflow(page)

    await page.evaluate(() => document.fonts.ready)
    expect(urls.some((url) => url.protocol === 'ws:' && url.pathname === '/game')).toBe(true)
    expect(externalUrls(page, urls)).toEqual([])
  })
}

test('넓은 화면: 두 패널이 늘 보이고 여는 버튼이 없다', async ({ page }) => {
  await page.setViewportSize(DESKTOP)
  await loginWithDevCookie(page)
  await enterAsSeedCharacter(page)

  await expect(page.getByRole('complementary', { name: '나' })).toBeInViewport()
  await expect(page.getByRole('region', { name: '방' })).toBeInViewport()
  await expect(page.getByRole('button', { name: '방', exact: true })).toHaveCount(0)
})

test('좁은 화면: 패널을 아래에서 열고 닫으면 초점이 메뉴로 돌아간다', async ({ page }) => {
  await page.setViewportSize(PHONE)
  await loginWithDevCookie(page)
  await enterAsSeedCharacter(page)

  const panels = [
    { opener: '방', panel: page.getByRole('group', { name: '방', exact: true }) },
    { opener: '소지품', panel: page.getByRole('complementary', { name: '나' }) },
  ]
  for (const { opener, panel } of panels) {
    await test.step(opener, async () => {
      await expect(panel).toBeHidden()
      expect(await lowButtons(page)).toEqual([])

      await pickMenu(page, opener)
      await expect(panel).toBeInViewport()
      await expect(panel).toBeFocused()
      await expectNoHorizontalOverflow(page)
      expect(await lowButtons(page)).toEqual([])

      await panel.getByRole('button', { name: '닫기' }).click()
      await expect(panel).toBeHidden()
      await expect(menuButton(page)).toBeFocused()

      await pickMenu(page, opener)
      await expect(panel).toBeFocused()
      await page.keyboard.press('Escape')
      await expect(panel).toBeHidden()
      await expect(menuButton(page)).toBeFocused()
    })
  }
})
