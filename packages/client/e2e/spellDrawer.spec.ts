import { expect, test, type Locator, type Page } from '@playwright/test'
import type { ServerEvent } from 'shared/protocol'

import { inventorySnapshotEvent } from '../src/test/inventoryFixtures.testutil'
import { makeRoom, roomEvent } from '../src/test/roomFixtures.testutil'
import { makeSpell, spellsEvent } from '../src/test/spellFixtures.testutil'
import { makeStats, statsEvent } from '../src/test/statsFixtures.testutil'
import { brokenText } from './brokenText'
import { serveGame } from './fakeGameServer'
import {
  DESKTOP,
  expectPressable,
  menuButton,
  openMenu,
  pickMenu,
  rectOf,
  saveTextSize,
} from './screenFit'

// 주문 서랍 e2e — jsdom에는 레이아웃이 없어 단위 테스트가 볼 수 없는 것(높이의 상한, 안에서 스크롤되는지, 로그와 `도망`이
// 화면에 남는지)을 본다. 주문을 많이 배운 캐릭터가 있어야 하므로 게임 소켓을 가짜 서버로 바꾼다.

const MIN_TOUCH_HEIGHT = 44
/** 로그의 본문 한 줄. 16px × 1.6 = 25.6px이고, 재는 높이가 정수로 반올림되므로 내림한다. */
const LOG_LINE_HEIGHT = 25
const GROUPS = ['attack', 'heal', 'aid'] as const
const FIRST = '주문이름1'
const LAST = '주문이름50'

const SPELLS = Array.from({ length: 50 }, (_, index) =>
  makeSpell({
    name: `주문이름${index + 1}`,
    group: GROUPS[Math.floor(index / 17)],
    manaCost: index + 1,
  }),
)

const ENTRY: readonly ServerEvent[] = [
  { type: 'session:entered', characterId: 'c1' },
  roomEvent(makeRoom({ exits: ['동', '북', '휴게실'] })),
  statsEvent(makeStats({ mpCurrent: 100, mpMax: 100 })),
  inventorySnapshotEvent('entry', []),
  spellsEvent(...SPELLS),
]

const input = (page: Page) => page.getByRole('textbox', { name: '명령' })
const flee = (page: Page) => page.getByRole('button', { name: '도망', exact: true })
const toggle = (page: Page) => page.getByRole('button', { name: '주문', exact: true })
const drawer = (page: Page) => page.getByRole('group', { name: '주문 고르기' })
const spell = (page: Page, name: string) =>
  drawer(page).getByRole('button', { name: new RegExp(`^${name} \\d+$`) })

const closeButton = (page: Page) => drawer(page).getByRole('button', { name: '닫기', exact: true })

/** 게임에 들어간 화면. 좁은 화면의 `주문`은 메뉴에 있다. */
async function enter(page: Page, viewport: Readonly<{ width: number; height: number }>) {
  const server = await serveGame(page, ENTRY)
  await page.setViewportSize(viewport)
  await page.goto('/')
  await expect(flee(page)).toBeEnabled()
  await page.evaluate(() => document.fonts.ready)
  return server
}

/** 서랍 위에서 휠을 돌려 끝까지 스크롤한다. */
async function scrollToEnd(page: Page): Promise<void> {
  await drawer(page).hover()
  await page.mouse.wheel(0, 10_000)
  await expect
    .poll(() => drawer(page).evaluate((it) => it.scrollHeight - it.clientHeight - it.scrollTop))
    .toBeLessThanOrEqual(1)
}

/** 로그의 안쪽 여백을 뺀, 글이 보이는 높이. */
const logTextHeight = (page: Page) =>
  page.getByRole('log').evaluate((it) => {
    const { paddingTop, paddingBottom } = getComputedStyle(it)
    return it.clientHeight - parseFloat(paddingTop) - parseFloat(paddingBottom)
  })

/** 서랍의 조상이 넘친 정도. 화면이나 입력 영역이 스크롤하게 되면 0보다 크다. */
const overflowOf = (locator: Locator) =>
  locator.evaluate((element) => {
    const sizes: number[] = []
    for (let it = element.parentElement; it !== null; it = it.parentElement) {
      sizes.push(it.scrollWidth - it.clientWidth, it.scrollHeight - it.clientHeight)
    }
    return Math.max(...sizes)
  })

for (const [name, viewport, limit] of [
  ['휴대폰', { width: 390, height: 844 }, 210],
  ['키보드가 올라온 휴대폰', { width: 390, height: 450 }, 144],
  ['넓은 화면', { width: 1280, height: 800 }, 256],
] as const) {
  test(`${name}: 주문 50개를 배워도 서랍은 상한 안에서 스크롤하고 로그와 도망이 남는다`, async ({
    page,
  }) => {
    const narrow = viewport.width <= 1080
    await enter(page, viewport)
    const opener = narrow ? menuButton(page) : toggle(page)
    await expect(opener).toBeEnabled()
    const fleeBefore = await rectOf(flee(page))

    await (narrow ? pickMenu(page, '주문') : toggle(page).click())
    await expect(drawer(page)).toBeVisible()
    await expect(closeButton(page)).toHaveCount(narrow ? 1 : 0)

    expect((await rectOf(drawer(page))).height).toBeLessThanOrEqual(limit)
    expect(await overflowOf(drawer(page))).toBeLessThanOrEqual(0)
    // 낮은 화면에서 줄어들어도 주문 한 줄은 다 보인다.
    await expect(spell(page, FIRST)).toBeInViewport({ ratio: 1 })
    expect(await logTextHeight(page)).toBeGreaterThanOrEqual(LOG_LINE_HEIGHT)
    await expect(page.getByRole('log')).toBeInViewport({ ratio: 1 })
    for (const shown of [flee(page), opener, input(page)]) {
      await expect(shown).toBeInViewport({ ratio: 1 })
    }
    // 서랍을 열어도 급할 때 누르는 버튼은 움직이지 않는다.
    expect(await rectOf(flee(page))).toEqual(fleeBefore)

    // 마지막 주문은 처음에 가려져 있고, 서랍 안에서 스크롤해야 보인다.
    const last = spell(page, LAST)
    await expect(last).not.toBeInViewport()
    await scrollToEnd(page)
    // 끝줄은 소수점 높이라 끝까지 스크롤해도 1px 안쪽이 잘릴 수 있다.
    await expect(drawer(page).getByText(/^숫자는 쓰는 도력입니다/)).toBeInViewport({ ratio: 0.9 })
    await last.scrollIntoViewIfNeeded()
    await expect(last).toBeInViewport({ ratio: 1 })
    if (narrow) {
      expect((await rectOf(last)).height).toBeGreaterThanOrEqual(MIN_TOUCH_HEIGHT)
    }

    await last.click()
    await expect(input(page)).toHaveValue(`${LAST} `)
    await expect(last).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('button', { name: '나에게 주문' })).toBeInViewport()
    await expect(flee(page)).toBeInViewport({ ratio: 1 })
  })
}

for (const [name, viewport] of [
  ['390×664', { width: 390, height: 664 }],
  ['320×568', { width: 320, height: 568 }],
  ['눕힌 휴대폰', { width: 844, height: 390 }],
  ['키보드가 올라온 휴대폰', { width: 390, height: 450 }],
] as const) {
  test(`${name}: 서랍을 스크롤해도 닫기가 주문과 겹치지 않고 남아 눌리고, 초점은 메뉴로 간다`, async ({
    page,
  }) => {
    await enter(page, viewport)
    await pickMenu(page, '주문')
    await expect(menuButton(page)).toBeFocused()
    const close = closeButton(page)
    const before = await rectOf(close)
    expect(before.height).toBeGreaterThanOrEqual(MIN_TOUCH_HEIGHT)
    await expectPressable(close)
    await expectPressable(spell(page, FIRST))

    await scrollToEnd(page)
    expect(await rectOf(close)).toEqual(before)
    await expect(close).toBeInViewport({ ratio: 1 })
    await expectPressable(close)
    await expectPressable(spell(page, LAST))

    await close.click()
    await expect(drawer(page)).toHaveCount(0)
    await expect(menuButton(page)).toBeFocused()
  })

  test(`${name}, 더 크게: 닫기와 주문의 글자가 잘리지 않는다`, async ({ page }) => {
    await saveTextSize(page, 'larger')
    await enter(page, viewport)
    await pickMenu(page, '주문')
    expect(await brokenText(drawer(page))).toEqual([])
    await expectPressable(closeButton(page))
    await expectPressable(spell(page, FIRST))
  })
}

test('닫기를 이어서 두 번 눌러도 그 자리의 다른 것을 누르지 않는다', async ({ page }) => {
  const { frames, send } = await enter(page, { width: 390, height: 664 })
  // 서랍이 닫히면 로그가 내려온다. 줄마다 누를 수 있는 표로 채운다.
  send({
    type: 'shop:list',
    items: Array.from({ length: 40 }, (_, index) => ({
      name: `물건${index}`,
      price: index + 1,
      kind: null,
    })),
  })
  await expect(page.getByRole('log').getByText('물건39')).toBeInViewport()
  await pickMenu(page, '주문')

  const { x, y, width, height } = await rectOf(closeButton(page))
  const sent = frames.length
  await page.mouse.dblclick(x + width / 2, y + height / 2)

  await expect(drawer(page)).toHaveCount(0)
  await expect(menuButton(page)).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByRole('log').locator('[aria-pressed="true"]')).toHaveCount(0)
  await expect(input(page)).toHaveValue('')
  await expect(menuButton(page)).toBeFocused()
  expect(frames).toHaveLength(sent)
})

test('폭이 바뀌면 닫기의 초점은 추천 줄의 주문으로, 거기서 다시 메뉴로 간다', async ({ page }) => {
  const phone = { width: 390, height: 664 }
  await enter(page, phone)
  await pickMenu(page, '주문')
  await closeButton(page).focus()

  await page.setViewportSize(DESKTOP)
  await expect(toggle(page)).toBeFocused()
  await expect(toggle(page)).toHaveAttribute('aria-expanded', 'true')
  await expect(closeButton(page)).toHaveCount(0)

  await page.setViewportSize(phone)
  await expect(menuButton(page)).toBeFocused()
  await expect(closeButton(page)).toBeVisible()
  const item = (await openMenu(page)).getByRole('button', { name: '주문', exact: true })
  await expect(item).toHaveAttribute('aria-expanded', 'true')
})
