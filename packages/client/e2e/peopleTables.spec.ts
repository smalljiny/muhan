import { expect, test, type Locator, type Page } from '@playwright/test'
import {
  CHARACTER_NAME_MAX,
  FAMILY_NAME_MAX_BYTES,
  FAMILY_TEXT,
  type ServerEvent,
} from 'shared/protocol'

import { makeRoom, roomEvent } from '../src/test/roomFixtures.testutil'
import { brokenText } from './brokenText'
import { serveGame } from './fakeGameServer'

// 그룹과 패거리의 표의 배치 e2e — 넘치거나 겹치는지, 칸이 맞는지는 jsdom이 모른다. 게임 소켓을 가짜 서버로 바꿔
// compose 스택과 dev 로그인이 없어도 된다.

const STORAGE_KEY = 'muhan:textSize:v1'
const NARROW = { width: 320, height: 640 }
/** 세 단이 함께 보이는 가장 좁은 폭. */
const NARROW_DESKTOP = { width: 1081, height: 800 }
const DESKTOP = { width: 1440, height: 900 }
const SCREENS = [
  ['320px, 보통', NARROW, 'normal'],
  ['320px, 더 크게', NARROW, 'larger'],
  ['1081px, 더 크게', NARROW_DESKTOP, 'larger'],
  ['1440px, 보통', DESKTOP, 'normal'],
] as const
type Viewport = Readonly<{ width: number; height: number }>

// 와이어가 받는 가장 긴 이름이다. 한글은 한 자가 2바이트다.
const LONG_NAME = '가'.repeat(CHARACTER_NAME_MAX)
const WIDE_NAME = 'W'.repeat(CHARACTER_NAME_MAX)
const LONG_FAMILY = '나'.repeat(FAMILY_NAME_MAX_BYTES / 2)
const WIDE_FAMILY = 'W'.repeat(FAMILY_NAME_MAX_BYTES)
const BIG = 1_234_567_890

const FAMILIES = [
  { name: LONG_FAMILY, boss: LONG_NAME, bossOnline: true },
  { name: WIDE_FAMILY, boss: WIDE_NAME, bossOnline: false },
  { name: '사악파', boss: null, bossOnline: false },
  { name: '낭인', boss: '철수', bossOnline: true },
]
const JOIN: ServerEvent = { type: 'family:composing', step: 'join', families: FAMILIES }
const TABLES: readonly ServerEvent[] = [
  {
    type: 'group:members',
    leader: { name: LONG_NAME, invisible: true, hp: BIG, mp: BIG },
    members: [
      { name: WIDE_NAME, invisible: true, hp: BIG, mp: BIG },
      { name: null, invisible: true, hp: 1234, mp: 0 },
      { name: '철수', invisible: false, hp: 7, mp: 50 },
    ],
  },
  {
    type: 'family:listing',
    view: {
      kind: 'online',
      family: LONG_FAMILY,
      status: 'applicant',
      people: [
        { name: LONG_NAME, applicant: true },
        { name: WIDE_NAME, applicant: true },
        { name: '철수', applicant: false },
      ],
    },
  },
  {
    type: 'family:listing',
    view: {
      kind: 'roster',
      family: WIDE_FAMILY,
      members: [
        { name: LONG_NAME, class: 3 },
        { name: WIDE_NAME, class: 5 },
        { name: '철수', class: 4 },
      ],
    },
  },
  {
    type: 'family:listing',
    view: { kind: 'all', families: FAMILIES.map(({ name, boss }) => ({ name, boss })) },
  },
  JOIN,
]
const ROW_COUNTS = [4, 3, 3, 4, 4]

const gameLog = (page: Page) => page.getByRole('log', { name: '기록' })
const tables = (page: Page) => gameLog(page).getByRole('region')

/** 고른 글자 크기로 게임에 들어가 이벤트를 받은 화면. */
async function open(
  page: Page,
  events: readonly ServerEvent[],
  viewport: Viewport = DESKTOP,
  size = 'normal',
) {
  const stored: [string, string] = [STORAGE_KEY, size]
  await page.addInitScript(([key, value]) => localStorage.setItem(key, value), stored)
  await page.setViewportSize(viewport)
  const entered: ServerEvent = { type: 'session:entered', characterId: 'c1' }
  const { frames } = await serveGame(page, [entered, roomEvent(makeRoom()), ...events])
  await page.goto('/')
  await expect(tables(page)).toHaveCount(events.length)
  await page.evaluate(() => document.fonts.ready)
  return { frames }
}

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

/** 표의 줄마다 줄 상자와, 글이 있는 칸의 상자. */
function rowsOf(table: Locator) {
  return table.getByRole('listitem').evaluateAll((all) => {
    const boxOf = (el: Element) => {
      const { left, top, right, bottom } = el.getBoundingClientRect()
      return { text: el.textContent ?? '', left, top, right, bottom }
    }
    return all.map((row) => ({
      ...boxOf(row),
      cells: [...row.children].filter((cell) => cell.textContent !== '').map(boxOf),
    }))
  })
}

for (const [name, viewport, size] of SCREENS) {
  test(`${name}: 다섯 표가 넘치지 않고 한 사람의 값이 제 줄에 있다`, async ({ page }) => {
    await open(page, TABLES, viewport, size)

    await test.step('표와 로그가 가로로 넘치지 않고 글자가 잘리거나 겹치지 않는다', async () => {
      expect.soft(await overflowOf(gameLog(page))).toEqual([0])
      expect.soft(await overflowOf(tables(page))).toEqual([0, 0, 0, 0, 0])
      for (const escaped of await escapeOf(tables(page))) {
        expect.soft(escaped).toBeLessThanOrEqual(0)
      }
      expect.soft(await overflowOf(page.locator('html'))).toEqual([0])
      expect.soft(await brokenText(gameLog(page))).toEqual([])
    })

    await test.step('이름과 값이 같은 줄 상자 안에 있고 줄끼리 겹치지 않는다', async () => {
      for (const [index, count] of ROW_COUNTS.entries()) {
        const rows = await rowsOf(tables(page).nth(index))
        expect.soft(rows).toHaveLength(count)
        for (const [at, row] of rows.entries()) {
          for (const cell of row.cells) {
            expect.soft(cell.left).toBeGreaterThanOrEqual(row.left)
            expect.soft(cell.right).toBeLessThanOrEqual(row.right)
            expect.soft(cell.top).toBeGreaterThanOrEqual(row.top)
            expect.soft(cell.bottom).toBeLessThanOrEqual(row.bottom)
          }
          const next = rows[at + 1]
          if (next !== undefined) expect.soft(next.top).toBeGreaterThanOrEqual(row.bottom)
        }
      }
    })

    await test.step('체력의 칸이 맞는다', async () => {
      const rows = await rowsOf(tables(page).first())
      const hp = rows.map(({ cells }) => cells.find(({ text }) => text.startsWith('체력 ')))
      expect(hp).toHaveLength(4)
      if (viewport.width > 1080) {
        // 넓은 화면에서는 오른쪽 끝이 줄마다 같다.
        const right = hp[0]?.right ?? NaN
        for (const cell of hp) expect.soft(cell?.right).toBeCloseTo(right, 0)
      } else {
        // 좁은 화면에서는 `대장`이 없어도 이름 아래에서 들여 쓰지 않는다.
        for (const [index, { cells }] of rows.entries()) {
          if (index > 0) expect.soft(hp[index]?.left).toBeCloseTo(cells[0]?.left ?? NaN, 0)
        }
      }
    })
  })
}

test('가입 목록 아래의 질문에 이름과 `예`를 치면 신청이 간다', async ({ page }) => {
  const { frames } = await open(page, [JOIN])
  const table = tables(page).first()
  const [which, name] = [FAMILY_TEXT.joinAskWhich, FAMILY_TEXT.joinAskName].map((text) =>
    table.getByText(text.trim(), { exact: true }),
  )
  const topOf = async (locator: Locator | undefined) => (await locator?.boundingBox())?.y ?? NaN
  const listBottom = await table
    .getByRole('list')
    .evaluate((el) => el.getBoundingClientRect().bottom)
  expect(await topOf(which)).toBeGreaterThanOrEqual(listBottom)
  expect(await topOf(name)).toBeGreaterThan(await topOf(which))

  const input = page.getByRole('textbox', { name: '명령' })
  await input.fill('낭인')
  await input.press('Enter')
  await expect(input).toHaveAttribute('placeholder', FAMILY_TEXT.joinConfirm('낭인'))
  await input.fill('예')
  await input.press('Enter')

  await expect.poll(() => frames).toContainEqual({ type: 'family:apply', name: '낭인' })
})
