import { expect, test, type Page } from '@playwright/test'
import type { ServerEvent } from 'shared/protocol'

import { makeRoom, roomEvent } from '../src/test/roomFixtures.testutil'
import { makeStats, statsEvent } from '../src/test/statsFixtures.testutil'
import { serveGame } from './fakeGameServer'

// 안 본 이야기의 점의 배치와 문서 제목 e2e — jsdom에는 레이아웃이 없어 단위 테스트가 볼 수 없는 것을 본다.
// 게임 소켓을 가짜 서버로 바꿔 compose 스택과 dev 로그인이 없어도 된다.

const NARROW_PHONE = { width: 320, height: 640 }
const PHONE = { width: 390, height: 844 }
const DESKTOP = { width: 1440, height: 900 }
/** 처음 있는 줄의 수. 가장 큰 화면에서도 로그가 넘친다. */
const INITIAL = 80

const said = (text: string): ServerEvent => ({
  type: 'chat:said',
  channel: 'say',
  speakerCharacterId: 'c2',
  speakerName: '가람',
  text,
})
const told = (text: string): ServerEvent => ({ type: 'chat:told', speakerName: '나래', text })
const attacked = (damage: number): ServerEvent => ({
  type: 'combat:attacked',
  targetInstanceId: 'm1',
  targetName: '생쥐',
  hit: true,
  damage,
  critical: false,
  fumble: false,
  died: false,
  attacks: [],
  targetHealth: { cells: 8, tier: 'yellow' },
})
const ENTRY: readonly ServerEvent[] = [
  { type: 'session:entered', characterId: 'c1' },
  roomEvent(makeRoom()),
  statsEvent(makeStats({ gold: 50 })),
  ...Array.from({ length: INITIAL }, (_, index) => said(`지난 말 ${index}번`)),
]

const gameLog = (page: Page) => page.getByRole('log', { name: '기록' })
const tabs = (page: Page) => page.getByRole('group', { name: '보기' })
const chatTab = (page: Page) => tabs(page).getByRole('button', { name: /^대화/ })
const dot = (page: Page) => tabs(page).locator('button > span[aria-hidden="true"]')
const newLines = (page: Page) => page.getByRole('button', { name: /맨 아래로$/ })

/** 게임에 들어가 지난 줄까지 받고 바닥에 있는 화면. */
async function enter(page: Page, viewport: { width: number; height: number }) {
  const { send } = await serveGame(page, ENTRY)
  await page.setViewportSize(viewport)
  await page.goto('/')
  await expect(gameLog(page).getByText(`지난 말 ${INITIAL - 1}번`)).toBeInViewport({ ratio: 1 })
  await page.evaluate(() => document.fonts.ready)
  return { send }
}

/** 바닥에서 300px 위로 올리고, 클라이언트가 그 scroll 이벤트를 처리할 때까지 기다린다. */
async function scrollUp(page: Page): Promise<void> {
  await gameLog(page).evaluate(async (el) => {
    el.scrollTop -= 300
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve(undefined))),
    )
  })
}

/** 탭 줄, 탭의 묶음, 탭마다의 자리와 크기. */
function framesOf(page: Page) {
  return tabs(page).evaluate((group) =>
    [group.parentElement, group, ...group.querySelectorAll('button')].map((el) => {
      if (el === null) throw new Error('탭 줄이 없다')
      const { x, y, width, height } = el.getBoundingClientRect()
      return { x, y, width, height }
    }),
  )
}

/** 점이 탭 안, 글자의 오른쪽 위에 있고 다른 것에 가리지 않는다. */
async function expectDotPlaced(page: Page): Promise<void> {
  await expect(dot(page)).toBeVisible()
  const placed = await dot(page).evaluate((el) => {
    const button = el.closest('button')
    const text = button?.firstChild
    if (!button || !text) throw new Error('점이 탭 안에 없다')
    const range = document.createRange()
    range.selectNodeContents(text)
    const mark = el.getBoundingClientRect()
    const box = button.getBoundingClientRect()
    const letters = range.getBoundingClientRect()
    return {
      sized: mark.width > 0 && mark.height > 0,
      inside:
        mark.left >= box.left &&
        mark.right <= box.right &&
        mark.top >= box.top &&
        mark.bottom <= box.bottom,
      rightOfText: mark.left >= letters.right,
      aboveMiddle: mark.bottom <= (letters.top + letters.bottom) / 2,
      onTop:
        document.elementFromPoint((mark.left + mark.right) / 2, (mark.top + mark.bottom) / 2) ===
        el,
    }
  })
  expect(placed).toEqual({
    sized: true,
    inside: true,
    rightOfText: true,
    aboveMiddle: true,
    onTop: true,
  })
}

for (const [name, viewport] of [
  ['320px', NARROW_PHONE],
  ['390px', PHONE],
  ['1440px', DESKTOP],
] as const) {
  test(`폭 ${name}: 점이 생겨도 탭과 탭 줄의 자리와 크기가 그대로이고, 보면 사라진다`, async ({
    page,
  }) => {
    const { send } = await enter(page, viewport)
    await tabs(page).getByRole('button', { name: '전투' }).click()
    await expect(dot(page)).toHaveCount(0)
    const before = await framesOf(page)

    send(told('어디야?'))
    await expect(chatTab(page)).toHaveAccessibleName('대화, 안 본 이야기 1개')
    await expectDotPlaced(page)
    expect(await framesOf(page)).toEqual(before)

    await chatTab(page).click()
    await expect(dot(page)).toHaveCount(0)
    await expect(chatTab(page)).toHaveAccessibleName('대화')
    expect(await framesOf(page)).toEqual(before)
  })
}

test('폭 320px: 점과 `99+` 새 글 버튼이 함께 있어도 넘치거나 겹치지 않는다', async ({ page }) => {
  const { send } = await enter(page, NARROW_PHONE)
  await scrollUp(page)
  const before = await framesOf(page)

  for (let index = 1; index <= 100; index += 1) send(told(`이야기 ${index}번`))
  await expect(newLines(page)).toHaveText('새 글 99+ · 맨 아래로')
  await expect(chatTab(page)).toHaveAccessibleName('대화, 안 본 이야기 100개')

  await expectDotPlaced(page)
  expect(await framesOf(page)).toEqual(before)
  const button = await newLines(page).boundingBox()
  const group = await tabs(page).boundingBox()
  if (button === null || group === null) throw new Error('버튼이나 탭이 보이지 않는다')
  expect(button.x).toBeGreaterThanOrEqual(group.x + group.width)
  expect(button.x + button.width).toBeLessThanOrEqual(NARROW_PHONE.width)
  const overflow = await newLines(page).evaluate((el) => [
    el.scrollWidth - el.clientWidth,
    el.scrollHeight - el.clientHeight,
    document.documentElement.scrollWidth - document.documentElement.clientWidth,
  ])
  expect(overflow).toEqual([0, 0, 0])
})

test('이야기를 받은 뒤 전투가 200건 넘게 와도 점이 남고, `대화` 탭에서 그 이야기를 읽는다', async ({
  page,
}) => {
  const { send } = await enter(page, PHONE)
  await tabs(page).getByRole('button', { name: '전투' }).click()
  send(told('어디야?'))
  await expect(chatTab(page)).toHaveAccessibleName('대화, 안 본 이야기 1개')

  // 피해를 줄마다 다르게 해 마지막 줄까지 왔는지 가린다.
  for (let damage = 1; damage <= 210; damage += 1) send(attacked(damage))
  await expect(gameLog(page).getByText('피해 210', { exact: false })).toBeInViewport({ ratio: 1 })
  await expect(chatTab(page)).toHaveAccessibleName('대화, 안 본 이야기 1개')
  await expect(dot(page)).toBeVisible()

  // 200건의 로그에서는 빠졌다.
  await tabs(page).getByRole('button', { name: '전체' }).click()
  await expect(gameLog(page).getByText('피해 210', { exact: false })).toBeInViewport({ ratio: 1 })
  await expect(gameLog(page).getByText('어디야?')).toHaveCount(0)
  await expect(dot(page)).toBeVisible()

  await chatTab(page).click()
  await expect(gameLog(page).getByText('어디야?')).toBeInViewport({ ratio: 1 })
  await expect(gameLog(page).getByText('지난 말 0번', { exact: false })).toHaveCount(1)
  await expect(dot(page)).toHaveCount(0)
})

test('고대비 모드에서도 점이 보인다', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' })
  const { send } = await enter(page, DESKTOP)
  await tabs(page).getByRole('button', { name: '전투' }).click()
  send(told('어디야?'))

  await expectDotPlaced(page)
  const shown = await chatTab(page).screenshot()
  await dot(page).evaluate((el) => {
    el.style.visibility = 'hidden'
  })
  expect((await chatTab(page).screenshot()).equals(shown)).toBe(false)
})

test('문서가 가려진 동안 온 이야기의 수가 제목에 보이고, 돌아오면 사라진다', async ({ page }) => {
  const { send } = await enter(page, DESKTOP)
  const title = await page.title()
  const setVisibility = (state: DocumentVisibilityState | null) =>
    page.evaluate((next) => {
      // null이면 덮어쓴 값을 지워 브라우저의 값으로 되돌린다.
      if (next === null) Reflect.deleteProperty(document, 'visibilityState')
      else Object.defineProperty(document, 'visibilityState', { configurable: true, value: next })
      document.dispatchEvent(new Event('visibilitychange'))
    }, state)

  await setVisibility('hidden')
  send(told('어디야?'))
  send(told('바빠?'))
  await expect(page).toHaveTitle(`(2) ${title}`)

  await setVisibility(null)
  await expect(page).toHaveTitle(title)
  await expect(chatTab(page)).toHaveAccessibleName('대화, 안 본 이야기 2개')
})
