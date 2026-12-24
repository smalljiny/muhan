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

/** 글쓰기 칸을 보는 폭. 모두 화면 키보드가 올라온 높이다. */
const COMPOSE_WIDTHS = [320, 360, 390]
const LANDSCAPE = { width: 844, height: 390 }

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

const MAIL: ServerEvent = { type: 'mail:composing', recipient: '나래' }
/** 좁은 화면에서 칸의 제목이 두 줄이 된다. */
const LONG_MAIL: ServerEvent = { type: 'mail:composing', recipient: '제갈공명이' }
const BOARD: ServerEvent = { type: 'board:composing' }
const GUIDE = /^새 줄에 마침표/
const NO_TEXT = '내용을 써야 합니다.'
const TOO_LONG_TITLE = '제목은 한글로 20자까지 쓸 수 있습니다.'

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

/** 글쓰기 칸의 요소들. */
function composeOf(page: Page) {
  const box = page.getByRole('region', { name: /쓰는 중$/ })
  return {
    box,
    heading: box.getByText(/쓰는 중$/),
    count: box.getByText(/^\d+ \/ \d+줄$/),
    title: box.getByRole('textbox', { name: '제목' }),
    body: box.getByRole('textbox', { name: '내용' }),
    guide: box.getByText(GUIDE),
    reason: box.getByRole('status'),
    cancel: box.getByRole('button', { name: '그만두기' }),
    submit: box.getByRole('button', { name: /^(보내기|올리기)$/ }),
  }
}

async function rectOf(locator: Locator) {
  const rect = await locator.boundingBox()
  if (rect === null) throw new Error('보이지 않는 요소다')
  return { ...rect, right: rect.x + rect.width, bottom: rect.y + rect.height }
}

/** 글 칸의 마지막 줄(치고 있는 줄)이 다른 것에 덮이거나 칸, 영역, 화면 밖으로 잘린 높이. */
function hiddenLineHeight(body: Locator) {
  return body.evaluate((it: HTMLTextAreaElement) => {
    const { lineHeight, paddingTop, fontSize } = getComputedStyle(it)
    const { left, right, top } = it.getBoundingClientRect()
    const height = parseFloat(lineHeight)
    const before = height * (it.value.split('\n').length - 1)
    const start = top + it.clientTop + parseFloat(paddingTop) + before - it.scrollTop
    const step = 0.25
    let hidden = 0
    for (let y = start + step / 2; y < start + height; y += step) {
      const shown = [left + 20, right - 20].every((x) => document.elementFromPoint(x, y) === it)
      if (!shown) hidden += step
    }
    return { hidden, leading: (height - parseFloat(fontSize)) / 2 }
  })
}

/** 까닭이 바뀐 뒤에도 치고 있는 줄이 보인다. 안에서 스크롤한 글 칸은 줄의 위아래 여백까지는 보이지 않는다. */
async function expectLineShown(page: Page, reason: string, scrolled = false): Promise<void> {
  const compose = composeOf(page)
  await expect(compose.reason).toHaveText(reason)
  await expect(compose.body).toBeFocused()
  const { leading } = await hiddenLineHeight(compose.body)
  // 화면이나 배너의 크기가 바뀌면 다음 프레임에 스크롤한다.
  await expect
    .poll(async () => (await hiddenLineHeight(compose.body)).hidden, {
      message: `까닭: ${reason || '없음'}`,
      timeout: 2_000,
    })
    .toBeLessThanOrEqual(scrolled ? leading : 0.5)
}

for (const width of COMPOSE_WIDTHS) {
  for (const [label, size] of SIZES) {
    test(`${width}×450, ${label}: 편지와 게시글을 쓰는 줄이 가려지지 않는다`, async ({ page }) => {
      const { send } = await enter(page, { width, height: 450 }, size)
      const { title, body } = composeOf(page)
      for (const mail of [MAIL, LONG_MAIL]) {
        send(mail)
        await expect(body).toBeFocused()
        await page.keyboard.type('안')
        await expectLineShown(page, '')
        await page.keyboard.press('Backspace')
        await expectLineShown(page, NO_TEXT)
        send(BOARD)
        await expect(title).toBeFocused()
      }

      await page.keyboard.press('Enter')
      await page.keyboard.type('안')
      await expectLineShown(page, '제목을 써야 합니다.')
      await title.fill('가'.repeat(21))
      await title.press('Enter')
      await page.keyboard.type('녕')
      await expectLineShown(page, TOO_LONG_TITLE)
      // 화면 키보드는 글 칸이 초점을 받은 뒤에 올라온다.
      await page.setViewportSize({ width, height: 844 })
      // 큰 화면을 그린 뒤에 줄여야 영역의 크기가 바뀐 것이 된다.
      await page.evaluate(
        () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
      )
      await page.setViewportSize({ width, height: 450 })
      await expectLineShown(page, TOO_LONG_TITLE)
      // 빠듯하지 않은 390px 보통은 배너가 뜨면 다음 글자를 칠 때 스크롤한다.
      if (width < 390 || size !== 'normal') {
        send(LONG_GUIDANCE)
        await expect(page.getByRole('alert')).toBeVisible()
        await expectLineShown(page, TOO_LONG_TITLE)
      }
      await title.fill('공지')
      await title.press('Enter')
      await expectLineShown(page, '')
      await page.keyboard.press('Backspace')
      await page.keyboard.press('Backspace')
      await expectLineShown(page, NO_TEXT)
      await page.keyboard.type('안\n녕')
      await expectLineShown(page, '', true)
      await body.fill('가\n'.repeat(100))
      await page.keyboard.type('가')
      await expectLineShown(page, '100줄까지 쓸 수 있습니다.', true)
    })
  }
}

for (const [name, viewport, size] of [
  ['320×450, 보통', { width: 320, height: 450 }, 'normal'],
  ['320×450, 더 크게', { width: 320, height: 450 }, 'larger'],
  ['360×450, 크게', { width: 360, height: 450 }, 'large'],
  ['390×450, 더 크게', PHONE_KEYBOARD, 'larger'],
] as const) {
  test(`${name}: 까닭은 칸의 제목 자리에 뜨고 두 버튼은 움직이지 않는다`, async ({ page }) => {
    const { send } = await enter(page, viewport, size)
    const { box, heading, count, title, body, guide, reason, cancel, submit } = composeOf(page)
    const buttons = async () => [await rectOf(cancel), await rectOf(submit)]
    /** 칸의 위에서 글을 쓰는 칸까지의 높이. */
    const headerHeight = async (field: Locator) => (await rectOf(field)).y - (await rectOf(box)).y

    for (const [draft, label, field] of [
      [LONG_MAIL, '제갈공명이에게 편지를 쓰는 중', body],
      [BOARD, '게시물을 쓰는 중', title],
    ] as const) {
      send(draft)
      await expect(page.getByRole('region', { name: label, exact: true })).toBeVisible()
      await expect(heading).toBeVisible()
      const before = await buttons()
      const [left, right] = before
      expect(left?.y).toBe(right?.y)
      const tall = await headerHeight(field)

      await body.fill('안')
      await body.fill('')
      const problem = draft === BOARD ? '제목을 써야 합니다.' : NO_TEXT
      await expect(reason).toHaveText(problem)
      await expect(page.getByText(problem)).toHaveCount(1)
      expect(await buttons()).toEqual(before)
      await expect(heading).toBeHidden()
      // 자리를 차지하지 않으면 두 줄이던 제목의 자리가 까닭의 한 줄로 준다.
      if (draft === LONG_MAIL) expect(await headerHeight(field)).toBeLessThan(tall)
      const [why, lines, whole] = [await rectOf(reason), await rectOf(count), await rectOf(box)]
      expect(why.y).toBeGreaterThanOrEqual(whole.y)
      expect(why.bottom).toBeLessThanOrEqual((await rectOf(field)).y)
      expect(why.right).toBeLessThanOrEqual(lines.x)
      expect(lines.right).toBeCloseTo(whole.right, 0)
      expect(lines.y).toBeLessThan(why.bottom)

      // 감춘 제목이 칸의 이름으로 남고, 감춘 안내는 스크린 리더가 읽는다.
      const named = page.getByRole('region', { name: label, exact: true })
      await expect(named).toBeVisible()
      expect(await named.ariaSnapshot()).toMatch(/새 줄에 마침표/)
      const { width, height } = await rectOf(guide)
      expect(Math.max(width, height)).toBeLessThanOrEqual(1)

      if (draft === BOARD) await title.fill('공지')
      await body.fill('안')
      await expect(reason).toBeEmpty()
      await expect(heading).toBeVisible()
      expect(await headerHeight(field)).toBeCloseTo(tall, 1)
      expect(await buttons()).toEqual(before)
      expect(await named.ariaSnapshot()).toMatch(/새 줄에 마침표/)
    }
  })
}

for (const [name, viewport] of [
  ['390×450, 보통', PHONE_KEYBOARD],
  ['눕힌 휴대폰', LANDSCAPE],
] as const) {
  test(`${name}: 마침표 안내가 버튼 왼쪽에 보인다`, async ({ page }) => {
    const { send } = await enter(page, viewport)
    const { title, body, guide, cancel } = composeOf(page)
    for (const draft of [MAIL, BOARD]) {
      send(draft)
      await expect(draft === BOARD ? title : body).toBeFocused()
      await expect(guide).toBeInViewport({ ratio: 1 })
      const [text, button] = [await rectOf(guide), await rectOf(cancel)]
      expect(text.width).toBeGreaterThan(100)
      expect(text.right).toBeLessThanOrEqual(button.x)
      expect((text.y + text.bottom) / 2).toBeCloseTo((button.y + button.bottom) / 2, 0)
    }
  })
}

for (const [name, viewport, size] of CHECKED_SCREENS) {
  test(`${name}: 글쓰기 칸의 글자가 잘리지 않는다`, async ({ page }) => {
    const { send } = await enter(page, viewport, size)
    const { title, body, reason } = composeOf(page)
    for (const draft of [LONG_MAIL, BOARD]) {
      send(draft)
      await expect(draft === BOARD ? title : body).toBeFocused()
      expect(await brokenText(page.locator('body'))).toEqual([])
      if (draft === BOARD) await title.fill('가'.repeat(21))
      else {
        await page.keyboard.type('안')
        await page.keyboard.press('Backspace')
      }
      await expect(reason).toHaveText(draft === BOARD ? TOO_LONG_TITLE : NO_TEXT)
      expect(await brokenText(page.locator('body'))).toEqual([])
    }
  })
}
