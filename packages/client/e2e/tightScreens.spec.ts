import { expect, test, type Locator, type Page } from '@playwright/test'
import type { ServerEvent } from 'shared/protocol'

import { makeItemView, inventorySnapshotEvent } from '../src/test/inventoryFixtures.testutil'
import { makeRoom, roomEvent } from '../src/test/roomFixtures.testutil'
import { makeStats, statsEvent } from '../src/test/statsFixtures.testutil'
import { brokenText } from './brokenText'
import { serveGame } from './fakeGameServer'

// 좁고 낮은 화면 e2e — 큰 글자나 화면 키보드로 자리가 모자랄 때 읽고 쓰는 글이 보이는지 잰다. jsdom에는 레이아웃이 없다.

type Viewport = Readonly<{ width: number; height: number }>
type TextSize = 'normal' | 'large' | 'larger'

const STORAGE_KEY = 'muhan:textSize:v1'
const SIZES = [
  ['보통', 'normal'],
  ['크게', 'large'],
  ['더 크게', 'larger'],
] as const
const DESKTOP = { width: 1440, height: 900 }
const PHONE = { width: 390, height: 844 }
/** 화면 키보드가 올라온 휴대폰. */
const PHONE_KEYBOARD = { width: 390, height: 450 }
/** 글자가 잘리는지 보는 화면. */
const CHECKED_SCREENS = [
  ['390×844, 크게', PHONE, 'large'],
  ['360×640, 더 크게', { width: 360, height: 640 }, 'larger'],
  ['320×450, 더 크게', { width: 320, height: 450 }, 'larger'],
  ['390×450, 더 크게', PHONE_KEYBOARD, 'larger'],
] as const

const ENTRY: readonly ServerEvent[] = [
  { type: 'session:entered', characterId: 'c1' },
  roomEvent(makeRoom({ exits: ['동', '북', '휴게실'] })),
  statsEvent(makeStats({ gold: 50 })),
  inventorySnapshotEvent('entry', [makeItemView()]),
]

/** 가장 긴 안내와 22자 문구. */
const LONG_GUIDANCE: ServerEvent = {
  type: 'error',
  code: 'session_state',
  message: '그 사람은 지금 편지를 받을 수 없습니다',
}
const LONG_GUIDANCE_TEXT =
  '세션 상태가 올바르지 않습니다. 다시 입력해 주세요. 그 사람은 지금 편지를 받을 수 없습니다'
const SHORT: ServerEvent = { type: 'error', code: 'rule_rejected', message: '글이 많습니다.' }
const THREE_LINES: ServerEvent = {
  type: 'error',
  code: 'rule_rejected',
  message: '못 올렸습니다.\n글이 많습니다.\n다시 올리세요.',
}

/** 글자 크기를 골라 둔 채로 게임에 들어간 화면. */
async function enter(page: Page, viewport: Viewport, size: TextSize = 'normal') {
  const stored: [string, string] = [STORAGE_KEY, size]
  await page.addInitScript(([key, value]) => localStorage.setItem(key, value), stored)
  const server = await serveGame(page, ENTRY)
  await page.setViewportSize(viewport)
  await page.goto('/')
  await expect(page.getByRole('button', { name: '도망', exact: true })).toBeEnabled()
  await page.evaluate(() => document.fonts.ready)
  return server
}

/** 오류를 보내고 뜬 배너. */
async function showError(page: Page, viewport: Viewport, error: ServerEvent, size?: TextSize) {
  const { send } = await enter(page, viewport, size)
  send(error)
  const banner = page.getByRole('alert')
  await expect(banner).toBeVisible()
  return { banner, dismiss: banner.getByRole('button', { name: '닫기' }) }
}

/** 배너의 안쪽 양 끝, `닫기`의 양 끝, `닫기`를 뺀 글자들. 글자는 문서 순서다. */
function measureBanner(banner: Locator) {
  return banner.evaluate((it) => {
    const style = getComputedStyle(it)
    const button = it.querySelector('button')
    if (button === null) throw new Error('`닫기`가 없다')
    const letters: { char: string; left: number; right: number; top: number; bottom: number }[] = []
    const walker = document.createTreeWalker(it, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      if (button.contains(node)) continue
      for (const [index, char] of [...(node.textContent ?? '')].entries()) {
        const range = document.createRange()
        range.setStart(node, index)
        range.setEnd(node, index + 1)
        const { left, right, top, bottom } = range.getBoundingClientRect()
        letters.push({ char, left, right, top, bottom })
      }
    }
    const edge = it.getBoundingClientRect().left + it.clientLeft
    const { left, right } = button.getBoundingClientRect()
    return {
      left: edge + parseFloat(style.paddingLeft),
      right: edge + it.clientWidth - parseFloat(style.paddingRight),
      gap: parseFloat(style.columnGap),
      space: parseFloat(style.fontSize) / 2,
      dismiss: { left, right },
      letters,
    }
  })
}

type Letter = Awaited<ReturnType<typeof measureBanner>>['letters'][number]

/** 글자를 화면의 줄로 묶는다. wordRight는 줄의 첫 낱말이 끝나는 곳이다. */
function linesOf(letters: readonly Letter[]) {
  const lines: { text: string; top: number; left: number; right: number; wordRight: number }[] = []
  for (const { char, top, left, right } of letters) {
    const line = lines.at(-1)
    if (char.trim() === '') {
      if (line !== undefined) line.text += ' '
    } else if (line === undefined || Math.abs(line.top - top) >= 1) {
      lines.push({ text: char, top, left, right, wordRight: right })
    } else {
      line.text += char
      line.right = right
      if (!line.text.includes(' ')) line.wordRight = right
    }
  }
  return lines.map((line) => ({ ...line, text: line.text.trim() }))
}

for (const width of [320, 360, 390]) {
  for (const [label, size] of SIZES) {
    test(`폭 ${width}px, ${label}: 오류의 안내와 문구가 \`닫기\`를 뺀 폭을 함께 쓴다`, async ({
      page,
    }) => {
      const { banner } = await showError(page, { width, height: 844 }, LONG_GUIDANCE, size)
      const { left, right, gap, space, dismiss, letters } = await measureBanner(banner)
      const end = dismiss.left - gap
      const lines = linesOf(letters)

      expect(dismiss.right).toBeCloseTo(right, 0)
      expect(lines.length).toBeGreaterThan(1)
      // 나란히 두면 문구의 줄이 배너의 왼쪽 끝에서 시작하지 않는다.
      const indented = lines.filter((line) => Math.abs(line.left - left) > 1)
      expect(indented.map(({ text }) => text)).toEqual([])
      expect(Math.max(...lines.map((line) => line.right))).toBeLessThanOrEqual(end + 0.5)
      // 다음 줄의 첫 낱말이 들 자리가 남으면 폭을 다 쓰지 않았거나 문구를 새 줄에서 시작한 것이다.
      const early = lines.filter((line, index) => {
        const before = lines[index - 1]
        const wordWidth = line.wordRight - line.left
        return before !== undefined && before.right + space + wordWidth <= end - 0.5
      })
      expect(early.map(({ text }) => text)).toEqual([])
      // 낱말 가운데서 줄이 바뀌면 이은 글이 달라진다.
      expect(lines.map(({ text }) => text).join(' ')).toBe(LONG_GUIDANCE_TEXT)
    })
  }
}

test('오류 문구 안의 줄바꿈이 남는다', async ({ page }) => {
  const { banner } = await showError(page, DESKTOP, THREE_LINES)
  const lines = linesOf((await measureBanner(banner)).letters)
  expect(lines.map(({ text }) => text)).toEqual([
    '오류가 발생했습니다. 못 올렸습니다.',
    '글이 많습니다.',
    '다시 올리세요.',
  ])
})

test('넓은 화면의 짧은 오류는 한 줄이다', async ({ page }) => {
  const { banner } = await showError(page, DESKTOP, SHORT)
  const lines = linesOf((await measureBanner(banner)).letters)
  expect(lines.map(({ text }) => text)).toEqual(['오류가 발생했습니다. 글이 많습니다.'])
})

test('키보드가 올라온 휴대폰: 넘치는 오류를 아래 화살표로 끝까지 읽고 Enter로 닫는다', async ({
  page,
}) => {
  const { banner, dismiss } = await showError(page, PHONE_KEYBOARD, THREE_LINES)
  /** 문구의 마지막 줄이 배너의 아래로 잘린 높이. */
  const hiddenBelow = async () => {
    const bottom = (await measureBanner(banner)).letters.at(-1)?.bottom ?? Infinity
    return bottom - (await banner.evaluate((it) => it.getBoundingClientRect().bottom))
  }
  expect(await hiddenBelow()).toBeGreaterThan(0)

  await dismiss.focus()
  await expect
    .poll(async () => {
      await page.keyboard.press('ArrowDown')
      return hiddenBelow()
    })
    .toBeLessThanOrEqual(0.5)
  await expect(banner).toBeVisible()
  await expect(dismiss).toBeFocused()

  await page.keyboard.press('Enter')
  await expect(banner).toBeHidden()
})

for (const [name, viewport, size] of CHECKED_SCREENS) {
  test(`${name}: 오류 배너의 글자가 잘리지 않는다`, async ({ page }) => {
    const { banner } = await showError(page, viewport, LONG_GUIDANCE, size)
    expect(await brokenText(banner)).toEqual([])
  })
}
