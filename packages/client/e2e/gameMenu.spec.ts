import { expect, test, type Locator, type Page } from '@playwright/test'
import type { ServerEvent } from 'shared/protocol'

import type { TextSize } from '../src/components/textSizeStorage'
import { inventorySnapshotEvent, makeItemView } from '../src/test/inventoryFixtures.testutil'
import { mapEvent } from '../src/test/mapFixtures.testutil'
import { makeRoom, roomEvent } from '../src/test/roomFixtures.testutil'
import { HEAL, spellsEvent } from '../src/test/spellFixtures.testutil'
import { makeStats, statsEvent } from '../src/test/statsFixtures.testutil'
import { brokenText } from './brokenText'
import { serveGame } from './fakeGameServer'
import {
  DESKTOP,
  expectPressable,
  menuButton,
  openMenu,
  openSettings,
  pickMenu,
  rectOf,
  saveTextSize,
} from './screenFit'

// 좁은 화면의 메뉴 e2e — 묶음이 어디에 뜨고 실제로 눌리는지, 감췄던 버튼이 초점을 받는지는 jsdom이 모른다. 게임 소켓을 가짜
// 서버로 바꾼다.

type Viewport = Readonly<{ width: number; height: number }>

const PHONE = { width: 390, height: 664 }
const LANDSCAPE = { width: 844, height: 390 }
const SCREENS = [
  ['390×664', PHONE],
  ['320×568', { width: 320, height: 568 }],
  ['눕힌 휴대폰', LANDSCAPE],
  ['키보드가 올라온 휴대폰', { width: 390, height: 450 }],
] as const
const NAMES = ['지도', '소지품', '방', '주문', '도움말', '설정'] as const
const GAP = 6
const MIN_WIDTH = 96
const BUTTON_HEIGHT = 44

const NO_EXITS = roomEvent(makeRoom({ exits: [] }))
const PAST: readonly ServerEvent[] = Array.from({ length: 60 }, (_, index) => ({
  type: 'chat:said',
  channel: 'say',
  speakerCharacterId: 'c2',
  speakerName: '가람',
  text: `지난 말 ${index}번`,
}))
const TALL_ERROR: ServerEvent = {
  type: 'error',
  code: 'internal',
  message: Array.from({ length: 30 }, (_, index) => `${index + 1}번째 까닭입니다.`).join('\n'),
}

const gameLog = (page: Page) => page.getByRole('log', { name: '기록' })
const itemOf = (group: Locator, name: string) => group.getByRole('button', { name, exact: true })

async function enter(
  page: Page,
  viewport: Viewport,
  events: readonly ServerEvent[] = [],
  size: TextSize = 'normal',
) {
  await saveTextSize(page, size)
  const entry: readonly ServerEvent[] = [
    { type: 'session:entered', characterId: 'c1' },
    roomEvent(makeRoom({ exits: ['동', '북', '휴게실'] })),
    statsEvent(makeStats({ gold: 50 })),
    inventorySnapshotEvent('entry', [makeItemView()]),
    spellsEvent(HEAL),
  ]
  const server = await serveGame(page, [...entry, ...events], ({ type }) => type === 'map:view')
  await page.setViewportSize(viewport)
  await page.goto('/')
  await expect(page.getByRole('button', { name: '도망', exact: true })).toBeEnabled()
  await page.evaluate(() => document.fonts.ready)
  return server
}

/** 묶음이 화면 안에 있고 `메뉴`의 바로 위에 뜬다. */
async function expectAbove(page: Page, group: Locator, width: number): Promise<void> {
  const [box, menu] = [await rectOf(group), await rectOf(menuButton(page))]
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.y).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(width)
  expect(Math.abs(box.y + box.height + GAP - menu.y)).toBeLessThanOrEqual(1)
  // 왼쪽으로 넘칠 때만 오른쪽으로 민다.
  if (box.x > 0) expect(Math.abs(box.x + box.width - menu.x - menu.width)).toBeLessThanOrEqual(1)
}

for (const [name, viewport, events] of [
  ...SCREENS.map((screen) => [...screen, []] as const),
  ['눕힌 휴대폰, 출구 없음', LANDSCAPE, [NO_EXITS]],
] as const) {
  test(`${name}: 여섯 버튼이 크기가 같고, 화면 안에 잘리지 않고 떠서 눌린다`, async ({ page }) => {
    await enter(page, viewport, events)
    const group = await openMenu(page)
    await expect(menuButton(page)).toBeFocused()
    await expectAbove(page, group, viewport.width)

    const sizes = new Set<string>()
    for (const label of NAMES) {
      await expectPressable(itemOf(group, label))
      const { width, height } = await rectOf(itemOf(group, label))
      expect(width).toBeGreaterThanOrEqual(MIN_WIDTH)
      expect(height).toBe(BUTTON_HEIGHT)
      sizes.add(width.toFixed(1))
    }
    expect(sizes.size).toBe(1)
  })
}

test('한 열은 아래에서부터 지도, 소지품, 방, 주문, 도움말, 설정이고 낮은 화면은 두 열이다', async ({
  page,
}) => {
  await enter(page, PHONE)
  const group = await openMenu(page)
  const places = async () => {
    const all = await Promise.all(NAMES.map((label) => rectOf(itemOf(group, label))))
    const [map] = all
    if (map === undefined) throw new Error('지도가 없다')
    // 지도에서 왼쪽으로 몇 열, 위로 몇 줄인지.
    return all.map(({ x, y, width, height }) => [
      Math.round((map.x - x) / (width + GAP)),
      Math.round((map.y - y) / (height + GAP)),
    ])
  }
  const oneColumn = NAMES.map((_name, row) => [0, row])
  const twoColumns = [
    [0, 0],
    [0, 1],
    [0, 2],
    [1, 0],
    [1, 1],
    [1, 2],
  ]
  expect(await places()).toEqual(oneColumn)
  const [first, last] = [await rectOf(itemOf(group, '설정')), await rectOf(itemOf(group, '지도'))]
  expect(last.y + last.height - first.y).toBe(294)

  // 연 채로 화면이 낮아지고 좁아져도 메뉴를 따라간다.
  await page.setViewportSize({ width: 390, height: 601 })
  await expect.poll(places).toEqual(oneColumn)
  await page.setViewportSize({ width: 390, height: 600 })
  await expect.poll(places).toEqual(twoColumns)
  const low = { width: 320, height: 568 }
  await page.setViewportSize(low)
  await expect.poll(places).toEqual(twoColumns)
  await expect(async () => expectAbove(page, group, low.width)).toPass({ timeout: 3000 })
})

test('자리가 모자라면 안에서 스크롤하고, 처음에는 아래쪽 끝이 보인다', async ({ page }) => {
  await enter(page, LANDSCAPE)
  // 로그의 높이가 남아 있어 지금 버튼으로는 넘치지 않는다. 버튼을 키워 넘치게 한다.
  await page.addStyleTag({ content: '#game-menu button { min-height: 120px }' })
  const group = await openMenu(page)
  const { hidden, below } = await group.evaluate((it) => ({
    hidden: it.scrollHeight - it.clientHeight,
    below: it.scrollHeight - it.clientHeight - it.scrollTop,
  }))
  expect(hidden).toBeGreaterThan(0)
  expect(below).toBeLessThanOrEqual(1)
  await expect(itemOf(group, '지도')).toBeInViewport({ ratio: 1 })
  for (const label of NAMES) await expectPressable(itemOf(group, label))
})

test('여닫아도 로그의 상자와 스크롤이 그대로다', async ({ page }) => {
  await enter(page, PHONE, PAST)
  const log = gameLog(page)
  await expect(log.getByText('지난 말 59번')).toBeInViewport({ ratio: 1 })
  const state = async () => ({
    box: await rectOf(log),
    scrollTop: await log.evaluate((it) => it.scrollTop),
  })
  const expectUnmoved = async () => {
    const before = await state()
    expect(before.scrollTop).toBeGreaterThan(0)
    await openMenu(page)
    expect(await state()).toEqual(before)
    await menuButton(page).click()
    await expect(page.getByRole('group', { name: '메뉴', exact: true })).toHaveCount(0)
    expect(await state()).toEqual(before)
  }
  await expectUnmoved()

  await log.evaluate((it) => {
    it.scrollTop -= 200
  })
  await expectUnmoved()
})

for (const [name, viewport] of SCREENS) {
  test(`${name}, 더 크게: 버튼의 이름이 잘리지 않는다`, async ({ page }) => {
    await enter(page, viewport, [], 'larger')
    const group = await openMenu(page)
    expect(await brokenText(group)).toEqual([])
    for (const label of NAMES) await expectPressable(itemOf(group, label))
  })

  test(`${name}: 설정 패널의 모든 조작에 닿는다`, async ({ page }) => {
    await enter(page, viewport)
    const panel = await openSettings(page)
    for (const name of ['캐릭터 설정', '로그아웃', '닫기']) {
      await expectPressable(panel.getByRole('button', { name, exact: true }))
    }
    const choices = panel.locator('label:has(input)')
    await expect(choices).toHaveCount(11 + 3 + 1)
    for (const choice of await choices.all()) {
      await choice.scrollIntoViewIfNeeded()
      // 스크롤이 px에 맞춰져 끝의 1px 미만이 잘릴 수 있다.
      await expect(choice).toBeInViewport({ ratio: 0.97 })
      await choice.click({ trial: true })
      expect((await rectOf(choice)).height).toBeGreaterThanOrEqual(BUTTON_HEIGHT)
    }
  })
}

test('긴 오류 배너가 떠 있어도 묶음이 그 위에 있다', async ({ page }) => {
  await enter(page, PHONE, [TALL_ERROR])
  const banner = page.getByRole('alert')
  await expect(banner).toBeVisible()
  const group = await openMenu(page)
  const [under, over] = [await rectOf(banner), await rectOf(group)]
  expect(under.y + under.height).toBeGreaterThan(over.y + BUTTON_HEIGHT)
  for (const label of NAMES) await expectPressable(itemOf(group, label))
})

test('못 쓰는 버튼이나 버튼 사이를 눌러도 열린 채이고, 바깥을 누르면 닫힌다', async ({ page }) => {
  const { close } = await enter(page, PHONE)
  await page.routeWebSocket('**/game', (socket) => socket.close())
  await close()
  const group = await openMenu(page)
  const map = itemOf(group, '지도')
  await expect(map).toBeDisabled()
  const [button, self] = [await rectOf(map), await rectOf(itemOf(group, '소지품'))]
  await page.mouse.click(button.x + button.width / 2, button.y + button.height / 2)
  await page.mouse.click(self.x + self.width / 2, (self.y + self.height + button.y) / 2)
  await expect(group).toBeVisible()
  await expect(menuButton(page)).toBeFocused()

  await gameLog(page).click({ position: { x: 20, y: 20 } })
  await expect(group).toHaveCount(0)
})

for (const [opener, id] of [
  ['소지품', 'self-panel'],
  ['방', 'room-panel'],
  ['설정', 'settings-panel'],
] as const) {
  test(`${opener} 패널은 연 채로 초점을 갖고, 닫으면 초점이 메뉴로 간다`, async ({ page }) => {
    await enter(page, PHONE)
    const panel = page.locator(`#${id}`)
    for (const close of [
      () => panel.getByRole('button', { name: '닫기', exact: true }).click(),
      () => page.keyboard.press('Escape'),
    ]) {
      await pickMenu(page, opener)
      await expect(panel).toBeFocused()
      await expect(panel).toBeVisible()
      await close()
      await expect(panel).toBeHidden()
      await expect(menuButton(page)).toBeFocused()
    }
    // 키보드만으로도 열고 닫는다.
    await page.keyboard.press('Enter')
    for (let step = 0; step <= NAMES.indexOf(opener); step += 1) await page.keyboard.press('Tab')
    await page.keyboard.press('Enter')
    await expect(panel).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(menuButton(page)).toBeFocused()
  })
}

test('묶음에 초점이 있을 때 글쓰기 칸이 열리면, 초점은 칸으로 가고 막힌 출구 줄에 tabindex가 남지 않는다', async ({
  page,
}) => {
  const { send } = await enter(page, PHONE)
  const exitRow = page.locator('[aria-label="이동"]')
  await itemOf(await openMenu(page), '방').focus()

  send({ type: 'mail:composing', recipient: '나래' })

  await expect(page.getByRole('textbox', { name: '내용' })).toBeFocused()
  await expect(exitRow).toHaveAttribute('inert')
  await expect(exitRow).not.toHaveAttribute('tabindex')
})

test('메뉴에서 연 지도를 닫으면 초점이 메뉴로 간다', async ({ page }) => {
  const { frames, send } = await enter(page, PHONE)
  await pickMenu(page, '지도')
  await expect.poll(() => frames.length).toBe(1)
  send(mapEvent())
  await expect(page.getByRole('dialog', { name: '지역 지도' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(menuButton(page)).toBeFocused()
})

test('폭이 바뀌면 묶음의 초점은 방 패널로, 넓은 화면의 패널과 머리글의 초점은 메뉴로 간다', async ({
  page,
}) => {
  const { close } = await enter(page, PHONE)
  const roomMap = page.locator('#room-panel').getByRole('button', { name: '지도', exact: true })
  await itemOf(await openMenu(page), '방').focus()
  await page.setViewportSize(DESKTOP)
  await expect(roomMap).toBeFocused()

  const header = page.locator('header')
  for (const place of [
    page.locator('#room-panel').getByRole('button', { name: /^북,/ }),
    page.locator('#self-panel').getByRole('button').first(),
    itemOf(header, '설정'),
    itemOf(header, '로그아웃'),
  ]) {
    await place.focus()
    await expect(place).toBeFocused()
    await page.setViewportSize(PHONE)
    await expect(menuButton(page)).toBeFocused()
    await page.setViewportSize(DESKTOP)
    await expect(roomMap).toBeFocused()
  }

  // 미연결이면 방 패널의 `지도`를 못 쓰므로 패널로 간다.
  await page.setViewportSize(PHONE)
  await page.routeWebSocket('**/game', (socket) => socket.close())
  await close()
  await expect(itemOf(await openMenu(page), '지도')).toBeDisabled()
  await page.setViewportSize(DESKTOP)
  await expect(page.locator('#room-panel')).toBeFocused()
})
