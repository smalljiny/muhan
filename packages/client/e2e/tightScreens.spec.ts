import { expect, test, type Locator, type Page } from '@playwright/test'
import type { ServerEvent } from 'shared/protocol'

import { makeItemView, inventorySnapshotEvent } from '../src/test/inventoryFixtures.testutil'
import { makeRoom, roomEvent } from '../src/test/roomFixtures.testutil'
import { makeStats, statsEvent } from '../src/test/statsFixtures.testutil'
import { linesOf, measureBanner } from './bannerLines'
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
const SHORT: ServerEvent = { type: 'error', code: 'internal', message: '글이 많습니다.' }
const THREE_LINES: ServerEvent = {
  type: 'error',
  code: 'internal',
  message: '못 올렸습니다.\n글이 많습니다.\n다시 올리세요.',
}
/** 낮은 화면의 로그를 넘치는 오류. */
const TALL: ServerEvent = {
  type: 'error',
  code: 'internal',
  message: Array.from({ length: 20 }, (_, index) => `${index + 1}번째 까닭입니다.`).join('\n'),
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
  const { banner, dismiss } = await showError(page, PHONE_KEYBOARD, TALL)
  /** 문구의 마지막 줄이 배너의 아래로 잘린 높이. */
  const hiddenBelow = async () => {
    const bottom = (await measureBanner(banner)).letters.at(-1)?.bottom ?? Infinity
    return bottom - (await banner.evaluate((it) => it.getBoundingClientRect().bottom))
  }
  expect(await hiddenBelow()).toBeGreaterThan(0)

  await dismiss.focus()
  await expect
    .poll(
      async () => {
        await page.keyboard.press('ArrowDown')
        return hiddenBelow()
      },
      { intervals: [100] },
    )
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
  // 화면의 크기가 바뀌면 다음 프레임에 스크롤한다.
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
      send(LONG_GUIDANCE)
      await expect(page.getByRole('alert')).toBeVisible()
      await expectLineShown(page, TOO_LONG_TITLE)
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

test('320×450, 더 크게: 배너가 뜬 채 까닭이 사라져 두 줄 제목이 돌아와도 쓰는 줄이 보인다', async ({
  page,
}) => {
  const { send } = await enter(page, { width: 320, height: 450 }, 'larger')
  send(LONG_MAIL)
  await expect(composeOf(page).body).toBeFocused()
  send(LONG_GUIDANCE)
  await expect(page.getByRole('alert')).toBeVisible()
  await page.keyboard.type('안')
  await page.keyboard.press('Backspace')
  await expectLineShown(page, NO_TEXT)
  await page.keyboard.type('안')
  await expectLineShown(page, '')
})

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

const FOUR_DIGITS = statsEvent(
  makeStats({ hpCurrent: 1234, hpMax: 1234, mpCurrent: 1234, mpMax: 1234 }),
)
const MIN_TOUCH_SIZE = 44
/** 체력이 한 줄일 때의 머리글 높이. */
const HEADER_HEIGHT = 48

/** 좁은 화면의 머리글에 있는 것들. */
function headerOf(page: Page) {
  const header = page.getByRole('banner')
  const vitals = page.getByRole('group', { name: '체력과 도력' })
  return {
    header,
    vitals,
    logo: header.getByRole('heading', { name: '무한대전' }),
    plug: header.getByRole('button', { name: /^(연결됨|끊김), / }),
    health: vitals.getByRole('meter', { name: '체력' }),
    mana: vitals.getByRole('meter', { name: '도력' }),
  }
}

/** 네 자리 체력과 도력을 받은 화면. */
async function enterWithFourDigits(page: Page, viewport: Viewport, size?: TextSize) {
  const server = await enter(page, viewport, size)
  server.send(FOUR_DIGITS)
  const { health, mana } = headerOf(page)
  for (const meter of [health, mana]) await expect(meter).toHaveAttribute('max', '1234')
  return server
}

/**
 * 체력과 도력의 칸과, 이름, 지금 값, 최대치의 글자가 조상의 칸과 화면 안에 얼마나 보이는지. 글자는 Range의 상자로
 * 잰다.
 */
function measureVitals(vitals: Locator) {
  return vitals.evaluate((group) => {
    const slack = 0.5
    const lettersOf = (node: Node) =>
      [...(node.textContent ?? '')].flatMap((letter, index) => {
        if (letter.trim() === '') return []
        const range = document.createRange()
        range.setStart(node, index)
        range.setEnd(node, index + 1)
        return [{ letter, rect: range.getBoundingClientRect(), from: node.parentElement }]
      })
    const screen = new DOMRect(0, 0, innerWidth, innerHeight)
    const boxesAbove = (from: Element | null): DOMRect[] => {
      if (from === null) return [screen]
      const rest = boxesAbove(from.parentElement)
      return getComputedStyle(from).display === 'inline'
        ? rest
        : [from.getBoundingClientRect(), ...rest]
    }
    const shownPart = (letters: ReturnType<typeof lettersOf>) => {
      const seen = letters.map(({ rect, from }) => {
        const boxes = boxesAbove(from)
        const whole = boxes.every(
          (box) =>
            rect.left >= box.left - slack &&
            rect.right <= box.right + slack &&
            rect.top >= box.top - slack &&
            rect.bottom <= box.bottom + slack,
        )
        const gone = boxes.some(
          (box) =>
            rect.right <= box.left + slack ||
            rect.left >= box.right - slack ||
            rect.bottom <= box.top + slack ||
            rect.top >= box.bottom - slack,
        )
        return whole ? '다 보임' : gone ? '안 보임' : '잘림'
      })
      const [first = '없음'] = seen
      return seen.every((it) => it === first) ? first : '잘림'
    }
    return [...group.querySelectorAll('meter')].map((meter) => {
      const vital = meter.parentElement ?? group
      const walker = document.createTreeWalker(vital, NodeFilter.SHOW_TEXT)
      const letters: ReturnType<typeof lettersOf> = []
      while (walker.nextNode() !== null) letters.push(...lettersOf(walker.currentNode))
      const slash = letters.findIndex(({ letter }) => letter === '/')
      const kept = letters.slice(0, slash)
      const { x, y, width, height } = vital.getBoundingClientRect()
      return {
        text: kept.map(({ letter }) => letter).join(''),
        now: shownPart(kept),
        max: shownPart(letters.slice(slash)),
        box: { x, y, width, height },
      }
    })
  })
}

/** 이름과 지금 값이 다 보이고 최대치는 다 보이거나 하나도 보이지 않는다. */
async function expectNowShown(page: Page) {
  const measured = await measureVitals(headerOf(page).vitals)
  expect(measured.map(({ text, now }) => [text, now])).toEqual([
    ['체력1234', '다 보임'],
    ['도력1234', '다 보임'],
  ])
  for (const { max } of measured) expect(max).not.toBe('잘림')
  const [health, mana] = measured
  if (health === undefined || mana === undefined) throw new Error('체력이나 도력이 없다')
  return { health, mana }
}

for (const width of [390, 320]) {
  for (const [label, size] of SIZES) {
    test(`폭 ${width}px, ${label}: 머리글에서 네 자리 체력과 도력의 지금 값이 잘리지 않는다`, async ({
      page,
    }) => {
      await enterWithFourDigits(page, { width, height: 844 }, size)
      const { header, vitals, logo, plug } = headerOf(page)

      await expectNowShown(page)
      expect(await header.evaluate((it) => it.scrollWidth - it.clientWidth)).toBeLessThanOrEqual(0)
      expect(await brokenText(header)).toEqual([])
      await expect(plug).toBeInViewport({ ratio: 1 })
      const [whole, icon] = [await rectOf(vitals), await rectOf(plug)]
      expect(Math.min(icon.width, icon.height)).toBeGreaterThanOrEqual(MIN_TOUCH_SIZE)
      expect(whole.x).toBeGreaterThanOrEqual((await rectOf(logo)).right)
      expect(whole.right).toBeLessThanOrEqual(icon.x)
      expect(whole.bottom).toBeLessThanOrEqual((await rectOf(header)).bottom)
    })
  }
}

for (const [name, width, max] of [
  ['폭 390px, 보통: 체력과 도력이 최대치까지 한 줄에 보인다', 390, '다 보임'],
  ['폭 320px, 보통: 최대치만 감추고 한 줄에 보인다', 320, '안 보임'],
] as const) {
  test(name, async ({ page }) => {
    await enterWithFourDigits(page, { width, height: 844 })
    const { header, vitals } = headerOf(page)
    const { health, mana } = await expectNowShown(page)

    expect((await rectOf(vitals)).bottom).toBeLessThanOrEqual((await rectOf(header)).bottom)
    expect([health.max, mana.max]).toEqual([max, max])
    expect(mana.box.y).toBeCloseTo(health.box.y, 1)
    expect(Math.abs(mana.box.width - health.box.width)).toBeLessThanOrEqual(1)
    expect((await rectOf(header)).height).toBe(HEADER_HEIGHT)
  })
}

test('폭 320px, 보통: 감춘 최대치로 스크롤해도 지금 값이 밀려 나가지 않는다', async ({ page }) => {
  await enterWithFourDigits(page, { width: 320, height: 844 })
  const { vitals } = headerOf(page)

  // 스크린 리더의 초점과 페이지에서 찾기는 감춘 글도 보이게 스크롤한다.
  for (const max of await vitals.getByText('/1234', { exact: true }).all()) {
    await max.evaluate((it) => it.scrollIntoView({ block: 'nearest' }))
  }

  const { health } = await expectNowShown(page)
  expect(health.max).toBe('안 보임')
})

test('폭 320px, 더 크게: 도력이 체력의 아래로 내려가고 머리글이 높아진다', async ({ page }) => {
  await enterWithFourDigits(page, { width: 320, height: 844 }, 'larger')
  const { health, mana } = await expectNowShown(page)

  expect(mana.box.x).toBeCloseTo(health.box.x, 1)
  expect(mana.box.y).toBeGreaterThanOrEqual(health.box.y + health.box.height)
  expect((await rectOf(headerOf(page).header)).height).toBeGreaterThan(HEADER_HEIGHT)
})

test('폭 320px, 더 크게: 머리글이 두 줄이어도 안내 칸은 연결 아이콘의 바로 아래에 뜬다', async ({
  page,
}) => {
  await enterWithFourDigits(page, { width: 320, height: 844 }, 'larger')
  const { header, plug } = headerOf(page)
  expect((await rectOf(header)).height).toBeGreaterThan(HEADER_HEIGHT)

  await plug.click()

  const notice = page.getByText('길게 누르면 끊깁니다').locator('..')
  await expect(notice).toBeInViewport({ ratio: 1 })
  expect((await rectOf(notice)).y).toBeCloseTo((await rectOf(plug)).bottom, 0)
})

for (const [label, size] of SIZES) {
  test(`폭 320px, ${label}: 끊겨서 흐려져도 체력과 도력의 자리는 그대로다`, async ({ page }) => {
    const { close } = await enterWithFourDigits(page, { width: 320, height: 844 }, size)
    const { vitals } = headerOf(page)
    const before = await measureVitals(vitals)

    await close()
    await expect(vitals).toHaveAccessibleDescription('연결이 끊겨 지금 값이 아닙니다')

    expect(await measureVitals(vitals)).toEqual(before)
  })
}

test('390×280: 체력과 도력이 화면 안에 다 보인다', async ({ page }) => {
  await enterWithFourDigits(page, { width: 390, height: 280 })
  await expect(headerOf(page).vitals).toBeInViewport({ ratio: 1 })
  await expectNowShown(page)
})

test('키보드가 올라온 휴대폰: 스탯을 받아도 머리글의 바로 아래에 탭 줄이 온다', async ({
  page,
}) => {
  await enterWithFourDigits(page, PHONE_KEYBOARD)
  const tabs = await rectOf(page.getByRole('group', { name: '보기' }))
  expect(tabs.y).toBeCloseTo((await rectOf(headerOf(page).header)).bottom, 0)
})
