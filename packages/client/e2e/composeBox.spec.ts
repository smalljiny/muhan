import { expect, test, type Locator, type Page } from '@playwright/test'
import type { ServerEvent } from 'shared/protocol'

import { makeItemView, inventorySnapshotEvent } from '../src/test/inventoryFixtures.testutil'
import { makeRoom, roomEvent } from '../src/test/roomFixtures.testutil'
import { makeStats, statsEvent } from '../src/test/statsFixtures.testutil'
import { serveGame } from './fakeGameServer'

// 글쓰기 칸 e2e — jsdom에는 레이아웃과 inert의 동작이 없어 단위 테스트가 볼 수 없는 것(버튼이 화면 안에 있는지, 막은
// 곳에 초점이 가는지)과 실제 Enter 키를 본다. 우체국과 게시판까지 걸어가지 않도록 게임 소켓을 가짜 서버로 바꾼다.
// 같은 까닭으로 입력란 힌트의 공백과 줄바꿈도 여기서 잰다.

const DESKTOP = { width: 1440, height: 900 }
const PHONE = { width: 390, height: 844 }
/** 화면 키보드가 올라온 휴대폰. */
const PHONE_KEYBOARD = { width: 390, height: 450 }
const LANDSCAPE = { width: 844, height: 390 }
const MIN_TOUCH_HEIGHT = 44
/** 글 칸 한 줄의 높이. 17px × 1.75다. */
const LINE_HEIGHT = 29.75

const MAIL: ServerEvent = { type: 'mail:composing', recipient: '나래' }
const BOARD: ServerEvent = { type: 'board:composing' }
const REJECTED: ServerEvent = {
  type: 'error',
  code: 'rule_rejected',
  message: '그 사람의 우편함이 가득 찼습니다.',
}

const ENTRY: readonly ServerEvent[] = [
  { type: 'session:entered', characterId: 'c1' },
  roomEvent(makeRoom({ exits: ['동', '북', '휴게실'] })),
  statsEvent(makeStats({ gold: 50 })),
  inventorySnapshotEvent('entry', [makeItemView()]),
]

/** 끊겼다 돌아온 뒤. `재접속됨` 줄이 계속 남는다. */
const RESUMED: readonly ServerEvent[] = [
  { type: 'session:resumed', characterId: 'c1' },
  ...ENTRY.slice(1),
]

/** 세 줄짜리 오류. */
const LONG_REJECTED: ServerEvent = {
  type: 'error',
  code: 'rule_rejected',
  message: '못 올렸습니다.\n글이 많습니다.\n다시 올리세요.',
}

/** 들어올 때 클라이언트가 스스로 보내는 프레임. */
const HANDSHAKE = ['system:ready', 'alias:list']

/** 게임 소켓에 붙어 방까지 들여보내는 가짜 서버. frames에는 들어온 뒤에 받은 것만 담는다. */
async function enter(
  page: Page,
  viewport: { width: number; height: number },
  events: readonly ServerEvent[] = ENTRY,
) {
  const server = await serveGame(page, events, ({ type }) => !HANDSHAKE.includes(type))
  await page.setViewportSize(viewport)
  await page.goto('/')
  await expect(input(page)).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  return server
}

const input = (page: Page) => page.getByRole('textbox', { name: '명령' })
const body = (page: Page) => page.getByRole('textbox', { name: '내용' })
const title = (page: Page) => page.getByRole('textbox', { name: '제목' })
const box = (page: Page) => page.getByRole('region', { name: /쓰는 중$/ })
const flee = (page: Page) => page.getByRole('button', { name: '도망', exact: true })
const lines = (count: number) => Array.from({ length: count }, (_, i) => `${i + 1}번째 줄입니다`)

async function rectOf(locator: Locator) {
  const rect = await locator.boundingBox()
  if (rect === null) throw new Error('보이지 않는 요소다')
  return rect
}

/** 요소와 그 조상이 가로로 넘친 폭. 넘친 것은 화면이 아니라 입력 영역 안에 갇히므로 조상까지 모두 잰다. */
function overflowOf(locator: Locator): Promise<number> {
  return locator.evaluate((element) => {
    const widths: number[] = []
    for (let it: Element | null = element; it !== null; it = it.parentElement) {
      widths.push(it.scrollWidth - it.clientWidth)
    }
    return Math.max(...widths)
  })
}

/** 두 버튼과 `도망`이 스크롤하지 않아도 모두 보이고, 버튼이 누를 만큼 높고, 가로로 넘치지 않는다. */
async function expectReachable(page: Page): Promise<void> {
  const buttons = box(page).getByRole('button')
  await expect(buttons).toHaveCount(2)
  for (const button of [...(await buttons.all()), flee(page)]) {
    await expect(button).toBeInViewport({ ratio: 1 })
    expect((await rectOf(button)).height).toBeGreaterThanOrEqual(MIN_TOUCH_HEIGHT)
  }
  expect(await overflowOf(box(page))).toBeLessThanOrEqual(0)
}

/** 글 칸이 `도망`과 버튼 사이에 보이는 높이. */
async function visibleBodyHeight(page: Page): Promise<number> {
  const text = await rectOf(body(page))
  const below = await rectOf(box(page).getByRole('button', { name: '올리기' }))
  // 눕힌 휴대폰에서는 `도망`이 칸의 왼쪽에 있어 가리지 않는다.
  const fleeBox = await rectOf(flee(page))
  const top = fleeBox.x + fleeBox.width <= text.x ? text.y : fleeBox.y + fleeBox.height
  return Math.min(text.y + text.height, below.y) - Math.max(text.y, top)
}

for (const [name, viewport] of [
  ['키보드가 올라온 휴대폰', PHONE_KEYBOARD],
  ['휴대폰', PHONE],
  ['눕힌 휴대폰', LANDSCAPE],
] as const) {
  test(`${name}: 편지를 40줄 써도 버튼이 화면 안에 있고 글 칸이 스크롤한다`, async ({ page }) => {
    const { frames, send } = await enter(page, viewport)
    send(MAIL)
    await expectReachable(page)

    await body(page).pressSequentially(lines(40).join('\n'))

    await expect(box(page)).toContainText('40 / 40줄')
    await expectReachable(page)
    expect(await body(page).evaluate((it) => it.scrollHeight > it.clientHeight)).toBe(true)

    await box(page).getByRole('button', { name: '보내기' }).click()
    await expect
      .poll(() => frames)
      .toContainEqual({ type: 'mail:send', recipient: '나래', lines: lines(40) })
  })

  test(`${name}: 게시글을 길게 써도, 오류 배너가 떠도 버튼이 화면 안에 있다`, async ({ page }) => {
    const { send } = await enter(page, viewport)
    send(BOARD)
    await title(page).fill('가'.repeat(20))
    await body(page).pressSequentially(lines(40).join('\n'))
    await expectReachable(page)

    send(REJECTED)
    await expect(page.getByRole('alert')).toBeInViewport({ ratio: 1 })
    await expectReachable(page)

    // 배너가 뜬 채로 이어 써도 글 칸이 `도망`과 버튼 사이에 한 줄 넘게 보인다.
    await body(page).press('End')
    await body(page).pressSequentially(' 끝')
    await expectReachable(page)
    expect(await visibleBodyHeight(page)).toBeGreaterThanOrEqual(LINE_HEIGHT)
  })
}

/** 스크롤한 배너에서 문구의 마지막 줄이 위나 아래로 잘린 높이. */
function hiddenLastLine(banner: Locator): Promise<number> {
  return banner.evaluate((it) => {
    const range = document.createRange()
    const message = it.querySelector('p:last-of-type')
    if (message !== null) range.selectNodeContents(message)
    const last = [...range.getClientRects()].at(-1)
    if (last === undefined) throw new Error('배너의 문구가 없다')
    const top = it.getBoundingClientRect().top + it.clientTop
    return Math.max(top - last.top, last.bottom - (top + it.clientHeight))
  })
}

for (const [name, events] of [
  ['들어온 뒤', ENTRY],
  ['재접속한 뒤', RESUMED],
] as const) {
  test(`키보드가 올라온 휴대폰, ${name}: 세 줄짜리 오류가 떠도 글 칸이 보이고 배너를 읽고 닫는다`, async ({
    page,
  }) => {
    const { send } = await enter(page, PHONE_KEYBOARD, events)
    send(BOARD)
    await title(page).fill('가'.repeat(20))
    await body(page).pressSequentially(lines(40).join('\n'))

    send(LONG_REJECTED)
    const banner = page.getByRole('alert')
    await expect(banner).toBeInViewport({ ratio: 1 })
    await expectReachable(page)
    expect(await visibleBodyHeight(page)).toBeGreaterThan(LINE_HEIGHT)

    const dismiss = banner.getByRole('button', { name: '닫기' })
    const overflow = await banner.evaluate((it) => it.scrollHeight - it.clientHeight)
    expect(overflow).toBeGreaterThan(0)
    await expect(dismiss).toBeInViewport({ ratio: 1 })

    // 이웃의 여백에 걸친 배너가 연결 상태와 체력을 가리지 않는다.
    const shown = await rectOf(banner)
    const status = await rectOf(page.getByRole('status', { name: '연결 상태' }))
    const vitals = page.getByRole('group', { name: '체력과 도력' })
    expect(status.y + status.height).toBeLessThanOrEqual(shown.y)
    expect((await rectOf(vitals.getByText('체력'))).y).toBeGreaterThanOrEqual(
      shown.y + shown.height,
    )

    // scrollTo는 스크롤을 막은 칸도 움직이므로 휠로 내린다.
    await banner.hover()
    await page.mouse.wheel(0, overflow)
    await expect.poll(() => banner.evaluate((it) => it.scrollTop)).toBe(overflow)
    // 내용의 높이가 소수라 끝까지 내리면 1px 안에서 어긋난다.
    expect(await hiddenLastLine(banner)).toBeLessThanOrEqual(0.5)
    await expect(dismiss).toBeInViewport({ ratio: 0.98 })

    await dismiss.click()
    await expect(banner).toBeHidden()
  })
}

test('재접속 안내는 낮은 화면에서만 숨는다', async ({ page }) => {
  await enter(page, PHONE, RESUMED)
  const notice = page.getByText('재접속됨', { exact: true })
  await expect(notice).toBeVisible()

  await page.setViewportSize(PHONE_KEYBOARD)
  await expect(notice).toBeHidden()

  await page.setViewportSize(PHONE)
  await expect(notice).toBeVisible()

  await page.setViewportSize({ width: 1366, height: 600 })
  await expect(notice).toBeVisible()
})

test('키보드가 올라온 휴대폰: 연결되기 전에 뜬 배너는 `재연결`을 가리지 않는다', async ({
  page,
}) => {
  await page.setViewportSize(PHONE_KEYBOARD)
  await serveGame(page, [LONG_REJECTED])
  await page.goto('/')

  const banner = await rectOf(page.getByRole('alert'))
  const reconnect = await rectOf(page.getByRole('button', { name: '재연결' }))
  expect(reconnect.y + reconnect.height).toBeLessThanOrEqual(banner.y)
})

test('편지는 내용에서 시작해 실제 Enter와 `.`으로 한 번 보내고 치던 글로 돌아온다', async ({
  page,
}) => {
  const { frames, send } = await enter(page, DESKTOP)
  await input(page).fill('단검 버')
  send(MAIL)
  await expect(body(page)).toBeFocused()

  await page.keyboard.type('안녕\n\n잘 지내니\n.')
  expect(frames).toEqual([])
  await page.keyboard.press('Enter')

  await expect(input(page)).toBeFocused()
  await expect(input(page)).toHaveValue('단검 버')
  await page.keyboard.type('려')
  await expect(input(page)).toHaveValue('단검 버려')
  // 칸을 닫은 Enter가 돌아온 입력줄까지 보내지 않는다.
  await expect
    .poll(() => frames)
    .toEqual([{ type: 'mail:send', recipient: '나래', lines: ['안녕', '', '잘 지내니'] }])
})

test('게시글은 제목에서 시작하고 Enter로 내용에 가서 `.`으로 올린다', async ({ page }) => {
  const { frames, send } = await enter(page, PHONE)
  send(BOARD)
  await expect(title(page)).toBeFocused()

  await page.keyboard.type('공지')
  await page.keyboard.press('Enter')
  await expect(body(page)).toBeFocused()
  await expect(body(page)).toHaveValue('')
  await page.keyboard.type('안녕\n.\n')

  await expect(input(page)).toBeFocused()
  await expect.poll(() => frames).toEqual([{ type: 'board:post', title: '공지', lines: ['안녕'] }])
})

for (const [name, viewport, blocked] of [
  ['넓은 화면', DESKTOP, ['#self-panel', '#room-panel', 'details']],
  ['좁은 화면', PHONE, ['[aria-label="이동"]', 'details', 'div:has(> [aria-controls])']],
] as const) {
  test(`${name}: Tab으로 돌아도 막은 곳에 초점이 가지 않고 눌리지 않는다`, async ({ page }) => {
    const { frames, send } = await enter(page, viewport)
    send(BOARD)
    await title(page).fill('공지')
    await body(page).fill('안녕')

    const visited = new Set<string>()
    for (let step = 0; step < 25; step += 1) {
      await page.keyboard.press('Tab')
      const focused = await page.evaluate(() => {
        const element = document.activeElement
        const inert = element?.closest('[inert]') != null
        return { inert, name: element?.textContent || element?.getAttribute('aria-label') || '' }
      })
      expect(focused.inert).toBe(false)
      visited.add(focused.name)
    }
    for (const reachable of ['도망', '그만두기', '올리기', '전투']) {
      expect(visited).toContain(reachable)
    }

    for (const selector of blocked) {
      const area = page.locator(selector)
      await expect(area).toHaveCount(1)
      const rect = await rectOf(area)
      const hit = await page.evaluate(
        ([at, x, y]) => document.elementFromPoint(x, y)?.closest(at) != null,
        [selector, rect.x + rect.width / 2, rect.y + rect.height / 2] as const,
      )
      expect(hit).toBe(false)
    }
    expect(frames).toEqual([])
  })
}

test('좁은 화면: 칸이 열리면 열린 패널이 닫히고 초점은 칸에 있다', async ({ page }) => {
  const { send } = await enter(page, PHONE)
  await page.getByRole('button', { name: '방', exact: true }).click()
  await expect(page.locator('#room-panel')).toBeVisible()

  send(MAIL)

  await expect(body(page)).toBeFocused()
  await expect(page.locator('#room-panel')).toBeHidden()
  await expectReachable(page)
})

test('넓고 낮은 화면: 추가 입력을 펼쳐 둔 채 써도 로그와 버튼이 남는다', async ({ page }) => {
  const { send } = await enter(page, { width: 1366, height: 650 })
  await page.getByText('추가 입력').click()
  send(BOARD)

  await expect(title(page)).toBeFocused()
  await expect(box(page).getByRole('button', { name: '올리기' })).toBeInViewport({ ratio: 1 })
  // 로그는 글이 보이지 않아도 여백만으로 36px이다.
  expect((await rectOf(page.getByRole('log'))).height).toBeGreaterThan(100)
})

test('까닭이 보여도 두 버튼이 움직이지 않는다', async ({ page }) => {
  const { send } = await enter(page, PHONE_KEYBOARD)
  send(MAIL)
  const cancel = box(page).getByRole('button', { name: '그만두기' })
  const before = await rectOf(cancel)

  await body(page).fill('안녕')
  await body(page).fill('')

  await expect(box(page).getByRole('status')).toHaveText('내용을 써야 합니다.')
  expect(await rectOf(cancel)).toEqual(before)
})

/** 투표를 열고 두 번째 문항까지 간다. 첫 문항은 로그에도 나오므로 힌트에만 보이는 두 번째로 잰다. */
async function openBallot(page: Page, first: string, second: string) {
  const { send } = await enter(page, PHONE)
  send({ type: 'vote:composing', revision: 1, questions: [first, second], alreadyVoted: false })
  const hint = page.locator('form p')
  await expect(hint).toHaveText(first)
  const before = await textSizeOf(hint)
  await input(page).fill('A')
  await input(page).press('Enter')
  await expect.poll(() => hint.textContent()).toBe(second)
  return { hint, before, after: await textSizeOf(hint) }
}

/** 글 자체의 크기. 힌트는 줄 전체를 차지하는 블록이라 상자의 폭은 글과 상관없이 같다. */
function textSizeOf(locator: Locator) {
  return locator.evaluate((element) => {
    const range = document.createRange()
    range.selectNodeContents(element)
    const { width, height } = range.getBoundingClientRect()
    return { width, height }
  })
}

test('힌트는 연속 공백을 접지 않는다', async ({ page }) => {
  const { before, after } = await openBallot(page, '가 나', '가     나')

  expect(after.width).toBeGreaterThan(before.width)
  expect(after.height).toBe(before.height)
})

for (const [name, question] of [
  ['공백이 섞인 긴 문장', '찬성하면  가를,   반대하면 나를 고릅니다. '.repeat(8)],
  // 한글은 글자 사이에서 줄이 바뀌므로 라틴 문자로 잇는다.
  ['띄어쓰기 없이 이어진 긴 글자', 'W'.repeat(200)],
] as const) {
  test(`휴대폰: ${name} 힌트는 옆으로 넘치지 않고 줄을 바꾼다`, async ({ page }) => {
    const { hint, before, after } = await openBallot(page, '가', question)

    expect(await overflowOf(hint)).toBeLessThanOrEqual(0)
    expect(after.height).toBeGreaterThanOrEqual(before.height * 2)
  })
}
