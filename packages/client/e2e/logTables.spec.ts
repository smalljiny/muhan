import { expect, test, type Locator, type Page } from '@playwright/test'
import type { ServerEvent } from 'shared/protocol'

import { makeItemView, inventorySnapshotEvent } from '../src/test/inventoryFixtures.testutil'
import { makeRoom, roomEvent } from '../src/test/roomFixtures.testutil'
import { makeStats, statsEvent } from '../src/test/statsFixtures.testutil'
import { serveGame } from './fakeGameServer'
import { menuButton, openSettings, tokenColor } from './screenFit'

// 로그 안의 표의 배치 e2e — jsdom에는 레이아웃이 없어 단위 테스트가 볼 수 없는 것(긴 글이 넘치는지, 줄의 높이)을 본다.
// 상점과 게시판이 있는 방까지 걸어가지 않도록 게임 소켓을 가짜 서버로 바꾼다. 그래서 다른 스펙과 달리 compose 스택과
// dev 로그인이 없어도 된다.

/** 휴대폰과 넓은 화면, 그리고 두 패널이 함께 보이는 가장 좁은 쪽의 넓은 배치. */
const PHONE = { width: 390, height: 844 }
const DESKTOP = { width: 1440, height: 900 }
const NARROW_DESKTOP = { width: 1100, height: 800 }
const MIN_TOUCH_HEIGHT = 44

// 와이어가 받는 가장 긴 글이다. 올린이는 40자, 제목은 40바이트, 본문 한 줄은 255바이트고 한글은 한 자가 2바이트다.
const LONG_NAME = '가'.repeat(40)
const LONG_TITLE = '나'.repeat(20)
const POSTED_AT = Date.UTC(2026, 11, 24, 0, 5)

const longEntry = {
  number: 12,
  author: LONG_NAME,
  postedAt: POSTED_AT,
  lineCount: 100,
  readnum: 12480,
  title: LONG_TITLE,
}

const TABLES: readonly ServerEvent[] = [
  {
    type: 'shop:list',
    items: [
      { name: '단검', price: 30, kind: 'thrust' },
      { name: '긴 칼', price: 40, kind: null },
      { name: '긴 창', price: 1_234_567_890, kind: 'pole' },
      { name: `${LONG_NAME}${LONG_NAME}`, price: 1_234_567_890, kind: null },
    ],
  },
  {
    type: 'board:listing',
    entries: [
      longEntry,
      { ...longEntry, number: 11, author: '철수', title: '인사', readnum: -1 },
      { ...longEntry, number: 10, author: 'W'.repeat(40), title: 'W'.repeat(40) },
    ],
  },
  { type: 'board:article', ...longEntry, lines: ['다'.repeat(127), 'W'.repeat(255), '짧은 줄'] },
]

const ENTRY: readonly ServerEvent[] = [
  { type: 'session:entered', characterId: 'c1' },
  roomEvent(makeRoom()),
  statsEvent(makeStats({ gold: 50 })),
  inventorySnapshotEvent('entry', [makeItemView()]),
  ...TABLES,
]

/** 세 표를 받은 뒤에 따로 보내는 설정 목록. 켜진 값과 꺼진 값, 수가 함께 있다. */
const OPTIONS: ServerEvent = {
  type: 'character:options',
  tells: true,
  broadcast: false,
  cheer: true,
  wimpy: 1_234_567_890,
  familyRecall: false,
}

/** 진입과 세 표를 보내는 가짜 서버. */
const serveTables = (page: Page) => serveGame(page, ENTRY)

const gameLog = (page: Page) => page.getByRole('log', { name: '기록' })
const tables = (page: Page) => gameLog(page).getByRole('region')

/** 요소마다 안의 내용이 제 폭을 넘은 만큼. */
function overflowOf(elements: Locator): Promise<number[]> {
  return elements.evaluateAll((all) => all.map((it) => it.scrollWidth - it.clientWidth))
}

/** 표 안의 요소가 표의 오른쪽 끝을 넘은 만큼. 넘친 것을 잘라 내는 요소가 있어도 잡는다. */
function escapeOf(elements: Locator): Promise<number[]> {
  return elements.evaluateAll((all) =>
    all.map((table) => {
      const { right } = table.getBoundingClientRect()
      return Math.max(
        ...[...table.querySelectorAll('*')].map((it) => it.getBoundingClientRect().right - right),
      )
    }),
  )
}

for (const [name, viewport] of [
  ['좁은 화면', PHONE],
  ['넓은 배치의 좁은 쪽', NARROW_DESKTOP],
] as const) {
  test(`${name}: 띄어쓰기 없는 긴 글이 있어도 표가 가로로 넘치지 않는다`, async ({ page }) => {
    await serveTables(page)
    await page.setViewportSize(viewport)
    await page.goto('/')
    await expect(tables(page)).toHaveCount(3)
    await page.evaluate(() => document.fonts.ready)

    expect(await overflowOf(gameLog(page))).toEqual([0])
    expect(await overflowOf(tables(page))).toEqual([0, 0, 0])
    for (const escaped of await escapeOf(tables(page))) expect(escaped).toBeLessThanOrEqual(0)
    expect(await overflowOf(page.locator('html'))).toEqual([0])
  })
}

test('좁은 화면: 줄과 할 일 버튼이 손가락으로 누를 만큼 높다', async ({ page }) => {
  await serveTables(page)
  await page.setViewportSize(PHONE)
  await page.goto('/')
  await expect(tables(page)).toHaveCount(3)

  const heights = await tables(page)
    .getByRole('button')
    .evaluateAll((all) => all.map((it) => it.getBoundingClientRect().height))

  // 상품 4줄, 글 3줄과 `써`, 다음 글과 `게시판`이다. 지운 11번은 건너뛰어 다음 글은 10번이다.
  expect(heights).toHaveLength(10)
  expect(Math.min(...heights)).toBeGreaterThanOrEqual(MIN_TOUCH_HEIGHT)
})

test('좁은 화면: 품목의 줄을 누르고 `사`를 누르면 그 상품을 산다', async ({ page }) => {
  const { frames } = await serveTables(page)
  await page.setViewportSize(PHONE)
  await page.goto('/')
  const input = page.getByRole('textbox', { name: '명령' })
  const row = gameLog(page).getByRole('button', { name: /^긴 창 / })

  await row.click()
  await expect(input).toHaveValue('긴 2 ')
  await expect(input).toBeFocused()
  await expect(row).toHaveAttribute('aria-pressed', 'true')

  await page
    .getByRole('group', { name: '이어 쓸 말' })
    .getByRole('button', { name: '사', exact: true })
    .click()

  await expect(input).toHaveValue('')
  await expect
    .poll(() => frames)
    .toContainEqual({ type: 'item:shop', action: 'buy', target: '긴', ordinal: 2 })
})

// 글자색은 규칙의 강도와 순서로만 정해져 단위 테스트가 볼 수 없다.
test('고른 줄과 다른 방의 표는 글자색이 바뀐다', async ({ page }) => {
  const { send } = await serveTables(page)
  await page.goto('/')
  const spear = gameLog(page).getByRole('button', { name: /^긴 창 / })
  const expectColor = async (row: Locator, token: string) => {
    const color = await tokenColor(page, token)
    for (const cell of await row.locator('span').all()) await expect(cell).toHaveCSS('color', color)
  }

  // 살 수 있는 상품은 종류만 고른 바탕에 맞춰 바뀐다.
  const dagger = gameLog(page).getByRole('button', { name: /^단검 / })
  const daggerKind = dagger.getByText('검', { exact: true })
  await expect(daggerKind).toHaveCSS('color', await tokenColor(page, '--color-text-muted'))
  await dagger.click()
  await expect(dagger).toHaveAttribute('aria-pressed', 'true')
  await expect(daggerKind).toHaveCSS('color', await tokenColor(page, '--color-text-notice'))

  await expectColor(spear, '--color-text-muted')
  await spear.click()
  await expect(spear).toHaveAttribute('aria-pressed', 'true')
  await expectColor(spear, '--color-text-notice')

  send(roomEvent(makeRoom({ roomId: 2 })))
  await expect(spear).toHaveAttribute('aria-disabled', 'true')
  for (const name of [/^단검 /, /^긴 창 /, /^12\s/, /^11\s+인사/]) {
    await expectColor(gameLog(page).getByRole('button', { name }), '--color-button-disabled-text')
  }
  await expect(gameLog(page).getByRole('button', { name: '써', exact: true })).toHaveCSS(
    'color',
    await tokenColor(page, '--color-button-disabled-text'),
  )
})

const optionsTable = (page: Page) => gameLog(page).getByRole('region', { name: '현재 설정 상태' })

test('좁은 화면: 설정의 줄이 손가락으로 누를 만큼 높고 가로로 넘치지 않는다', async ({ page }) => {
  const { send } = await serveTables(page)
  await page.setViewportSize(PHONE)
  await page.goto('/')
  await expect(tables(page)).toHaveCount(3)
  send(OPTIONS)
  const rows = optionsTable(page).getByRole('button')
  await expect(rows).toHaveCount(5)

  const heights = await rows.evaluateAll((all) =>
    all.map((it) => it.getBoundingClientRect().height),
  )

  expect(Math.min(...heights)).toBeGreaterThanOrEqual(MIN_TOUCH_HEIGHT)
  expect(await overflowOf(optionsTable(page))).toEqual([0])
  for (const escaped of await escapeOf(optionsTable(page))) expect(escaped).toBeLessThanOrEqual(0)
})

test('설정의 값은 켜짐과 꺼짐의 색이 다르고, 못 쓰거나 듣지 않으면 줄이 모두 흐리다', async ({
  page,
}) => {
  const { send } = await serveTables(page)
  await page.goto('/')
  await expect(tables(page)).toHaveCount(3)
  send(OPTIONS)
  const row = (name: string) =>
    optionsTable(page).getByRole('button', { name: new RegExp(`^${name} `) })
  const cells = (name: string) => row(name).locator('span')
  const positive = await tokenColor(page, '--color-positive')
  const muted = await tokenColor(page, '--color-text-muted')
  const disabled = await tokenColor(page, '--color-button-disabled-text')
  const names = ['이야기듣기', '잡담듣기', '환호듣기', '도망수치', '패거리귀환']
  const expectFaded = async () => {
    for (const name of names) {
      for (const cell of await cells(name).all()) await expect(cell).toHaveCSS('color', disabled)
    }
  }

  for (const name of ['이야기듣기', '환호듣기', '도망수치']) {
    await expect(cells(name).last()).toHaveCSS('color', positive)
  }
  for (const name of ['잡담듣기', '패거리귀환']) {
    await expect(cells(name).last()).toHaveCSS('color', muted)
  }

  send({ type: 'board:composing' })
  await expect(row('도망수치')).toBeDisabled()
  await expectFaded()

  send({ type: 'session:entered', characterId: 'c2' })
  await expect(row('도망수치')).toHaveAttribute('aria-disabled', 'true')
  await expect(row('도망수치')).not.toHaveAttribute('disabled')
  await expectFaded()
})

const optionsButton = (scope: Page | Locator) =>
  scope.getByRole('button', { name: '설정', exact: true })

/** 설정 표를 여는 버튼. 좁은 화면에서는 `설정` 패널을 열어야 보인다. */
async function showOptionsButton(page: Page, viewport: typeof PHONE): Promise<Locator> {
  if (viewport === DESKTOP) return optionsButton(page.locator('header'))
  return (await openSettings(page)).getByRole('button', { name: '캐릭터 설정' })
}

for (const [name, viewport] of [
  ['넓은 화면', DESKTOP],
  ['좁은 화면', PHONE],
] as const) {
  test(`${name}: 설정 버튼을 누르면 로그의 바닥에 설정 표가 보인다`, async ({ page }) => {
    const { frames, send } = await serveTables(page)
    await page.setViewportSize(viewport)
    await page.goto('/')
    await expect(tables(page)).toHaveCount(3)
    // 좁은 화면의 것은 메뉴 안에 있다.
    await expect(optionsButton(page)).toHaveCount(viewport === DESKTOP ? 1 : 0)
    await page.getByRole('button', { name: '전투', exact: true }).click()
    const button = await showOptionsButton(page, viewport)
    const box = await button.boundingBox()
    if (box === null) throw new Error('설정 버튼이 보이지 않는다')
    expect(box.x + box.width).toBeLessThanOrEqual(viewport.width)
    if (viewport === PHONE) expect(box.height).toBeGreaterThanOrEqual(MIN_TOUCH_HEIGHT)

    await button.click()
    await expect.poll(() => frames).toContainEqual({ type: 'character:setOption' })
    send(OPTIONS)

    await expect(optionsTable(page).getByRole('button').last()).toBeInViewport({ ratio: 1 })
    expect(await overflowOf(page.locator('html'))).toEqual([0])
  })
}

// 브라우저는 폭이 바뀐 것을 구독마다 따로 알려, 두 자리의 버튼이 다른 때에 바뀔 수 있다.
test('폭이 바뀌면 설정 버튼의 초점이 메뉴로, 설정 패널의 초점이 머리글의 설정 버튼으로 간다', async ({
  page,
}) => {
  await serveTables(page)
  await page.setViewportSize(DESKTOP)
  await page.goto('/')
  await expect(tables(page)).toHaveCount(3)
  const inHeader = optionsButton(page.locator('header'))
  await inHeader.focus()

  await page.setViewportSize(PHONE)
  await expect(menuButton(page)).toBeFocused()
  await expect(inHeader).toHaveCount(0)
  await openSettings(page)

  await page.setViewportSize(DESKTOP)
  await expect(inHeader).toBeFocused()
  await expect(menuButton(page)).toHaveCount(0)
})

/** 긴 이름과 띄어쓰기 없는 긴 본문의 편지 뒤에 짧은 편지가 온다. */
const LETTERS: ServerEvent = {
  type: 'mail:letters',
  letters: [
    { id: 'l1', sender: LONG_NAME, sentAt: POSTED_AT, lines: ['다'.repeat(39), 'W'.repeat(79)] },
    { id: 'l2', sender: 'W'.repeat(40), sentAt: POSTED_AT, lines: ['W'.repeat(79)] },
    { id: 'l3', sender: '나래', sentAt: POSTED_AT, lines: ['안녕', '', '  들여쓰기'] },
  ],
}

test('좁은 화면: 받은 편지가 넘치지 않고, `답장 쓰기`를 누르면 글쓰기 칸이 열린다', async ({
  page,
}) => {
  const { frames, send } = await serveTables(page)
  await page.setViewportSize(PHONE)
  await page.goto('/')
  await expect(tables(page)).toHaveCount(3)
  send(LETTERS)
  const letters = gameLog(page).getByRole('region', { name: /에게서 온 편지$/ })
  await expect(letters).toHaveCount(3)
  await page.evaluate(() => document.fonts.ready)

  expect(await overflowOf(gameLog(page))).toEqual([0])
  expect(await overflowOf(letters)).toEqual([0, 0, 0])
  for (const escaped of await escapeOf(letters)) expect(escaped).toBeLessThanOrEqual(0)
  expect(await overflowOf(page.locator('html'))).toEqual([0])
  const heights = await letters
    .getByRole('button')
    .evaluateAll((all) => all.map((it) => it.getBoundingClientRect().height))
  expect(heights).toHaveLength(3)
  expect(Math.min(...heights)).toBeGreaterThanOrEqual(MIN_TOUCH_HEIGHT)

  const letter = letters.last()
  await expect(letter).toContainText('2026년 12월 24일 9시 5분')
  // 빈 줄과 들여쓰기가 화면에도 남는지는 innerText가 안다.
  expect(await letter.locator('p').innerText()).toBe('안녕\n\n  들여쓰기')

  await letter.getByRole('button', { name: '나래에게 답장 쓰기' }).click()
  await expect.poll(() => frames).toContainEqual({ type: 'mail:compose', recipient: '나래' })
  send({ type: 'mail:composing', recipient: '나래' })

  await expect(page.getByText('나래에게 편지를 쓰는 중')).toBeVisible()
  await expect(page.getByRole('textbox', { name: '내용' })).toBeVisible()
})
