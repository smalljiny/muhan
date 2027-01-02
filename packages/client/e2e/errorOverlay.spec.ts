import { expect, test, type Locator, type Page } from '@playwright/test'
import type { ServerEvent } from 'shared/protocol'

import { inventorySnapshotEvent, makeItemView } from '../src/test/inventoryFixtures.testutil'
import { makeRoom, roomEvent } from '../src/test/roomFixtures.testutil'
import { COMBAT_EVENT_SAMPLES } from '../src/test/serverEventSamples.combat.testutil'
import { SOCIAL_EVENT_SAMPLES } from '../src/test/serverEventSamples.social.testutil'
import { makeStats, statsEvent } from '../src/test/statsFixtures.testutil'
import { hiddenLastLine } from './bannerLines'
import { serveGame } from './fakeGameServer'
import { input, mapFrame, near, openMap, PHONE, picture } from './regionMapScreen'
import { DESKTOP, openSettings, rectOf } from './screenFit'

// 오류 배너와 거절의 안내의 자리 e2e — 화면을 밀지 않고 정한 칸 위에 겹치는지와 안내의 색을 잰다. jsdom에는 레이아웃이 없다.

const PHONE_KEYBOARD = { width: 390, height: 450 }
const SCREENS = [
  ['1440×900', DESKTOP],
  ['960×800', { width: 960, height: 800 }],
  ['390×844', PHONE],
  ['390×450', PHONE_KEYBOARD],
] as const
type Viewport = Readonly<{ width: number; height: number }>
/** 이 폭부터 체력 표시가 머리글에, 출구 줄이 로그의 아래에 있다. */
const NARROW_WIDTH = 1080

const ERROR: ServerEvent = { type: 'error', code: 'internal', message: '잠시 뒤 다시 하세요.' }
const STICKY: ServerEvent = { type: 'error', code: 'forbidden', message: '할 수 없는 일입니다.' }
/** 가장 큰 화면의 로그도 넘친다. */
const LONG_ERROR: ServerEvent = {
  type: 'error',
  code: 'internal',
  message: Array.from({ length: 60 }, (_, index) => `${index + 1}번째 까닭입니다.`).join('\n'),
}
const REJECTED_TEXT = '조금 더 기다리세요.'
const REJECTED: ServerEvent = { type: 'error', code: 'rule_rejected', message: REJECTED_TEXT }
const LOGOUT_FAILED = '로그아웃하지 못했습니다. 다시 시도해 주세요.'

const HERO = { characterId: 'c1', name: '제갈공명이', class: 1, race: 1, level: 127 }
const SELECTING: readonly ServerEvent[] = [{ type: 'session:characterList', characters: [HERO] }]
const HIT = COMBAT_EVENT_SAMPLES['combat:attacked']
const SAID = SOCIAL_EVENT_SAMPLES['chat:said']
const ENTRY: readonly ServerEvent[] = [
  { type: 'session:entered', characterId: 'c1' },
  roomEvent(makeRoom({ exits: ['동', '북', '휴게실'] })),
  statsEvent(makeStats({ gold: 50 })),
  inventorySnapshotEvent('entry', [makeItemView()]),
  ...Array.from({ length: 80 }, () => HIT),
]

const button = (scope: Page | Locator, name: string) =>
  scope.getByRole('button', { name, exact: true })
const gameLog = (page: Page) => page.getByRole('log', { name: '기록' })
const banners = (page: Page) => page.getByRole('alert')
const dismissOf = (banner: Locator) => button(banner, '닫기')
const newLines = (page: Page) => page.getByRole('button', { name: /맨 아래로$/ })

async function open(page: Page, viewport: Viewport, events: readonly ServerEvent[]) {
  const server = await serveGame(page, events)
  await page.setViewportSize(viewport)
  await page.goto('/')
  await expect(events === ENTRY ? gameLog(page) : page.getByText(HERO.name)).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  return server
}

/** 배너가 가리지 않아야 하는 게임 화면의 요소. */
function uncovered(page: Page, { width }: Viewport): readonly Locator[] {
  return [
    page.getByRole('banner'),
    page.getByRole('group', { name: '보기' }),
    page.getByRole('group', { name: '이어 쓸 말' }),
    input(page),
    ...(width > NARROW_WIDTH
      ? []
      : [
          page.getByRole('group', { name: '체력과 도력' }),
          page.getByRole('list', { name: '출구', exact: true }),
        ]),
  ]
}

const rectsOf = (locators: readonly Locator[]) => Promise.all(locators.map(rectOf))

/** 두 요소가 겹친 가로와 세로 가운데 작은 쪽. 0 이하이면 겹치지 않는다. */
async function overlapOf(one: Locator, other: Locator): Promise<number> {
  const [a, b] = [await rectOf(one), await rectOf(other)]
  return Math.min(
    Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x),
    Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y),
  )
}

/** 배너가 칸의 위쪽 끝에 맞고 폭을 함께 쓰며 칸을 넘지 않는다. */
async function expectAtTopOf(banner: Locator, area: Locator): Promise<void> {
  const [shown, whole] = [await rectOf(banner), await rectOf(area)]
  near(shown.x, whole.x)
  near(shown.y, whole.y)
  near(shown.width, whole.width)
  expect(shown.height).toBeLessThanOrEqual(whole.height + 0.5)
}

/** 글자와 아랫선의 계산된 색이 안내의 것이고, 안의 어느 글자나 선도 오류의 붉은색이 아니다. */
async function expectNoticeColors(notice: Locator): Promise<void> {
  const { painted, line, tokens } = await notice.evaluate((el) => {
    const probe = document.createElement('span')
    document.body.append(probe)
    const colorOf = (token: string) => {
      probe.style.color = `var(${token})`
      return getComputedStyle(probe).color
    }
    const tokens = {
      text: colorOf('--color-text-notice'),
      line: colorOf('--color-divider'),
      danger: colorOf('--color-danger'),
    }
    probe.remove()
    const painted = [el, ...el.querySelectorAll('*')].map((it) => {
      const { color, borderTopColor, borderRightColor, borderBottomColor, borderLeftColor } =
        getComputedStyle(it)
      const borders = [borderTopColor, borderRightColor, borderBottomColor, borderLeftColor]
      return { tag: it.tagName, color, borders }
    })
    const { borderBottomColor, borderBottomWidth } = getComputedStyle(el)
    return { painted, line: `${borderBottomWidth} ${borderBottomColor}`, tokens }
  })
  expect(new Set(Object.values(tokens)).size).toBe(3)
  expect(line).toBe(`1px ${tokens.line}`)
  expect(painted.filter(({ tag }) => tag === 'P').map(({ color }) => color)).toEqual([tokens.text])
  expect(painted.flatMap(({ color, borders }) => [color, ...borders])).not.toContain(tokens.danger)
}

for (const [name, viewport] of SCREENS) {
  test.describe(name, () => {
    test('게임: 오류가 뜨고 닫혀도 다른 요소는 그대로이고 가려지지 않는다', async ({ page }) => {
      const { send } = await open(page, viewport, ENTRY)
      const others = uncovered(page, viewport)
      const placed = [...others, gameLog(page)]
      const before = await rectsOf(placed)

      send(ERROR)
      const banner = banners(page)
      await expect(banner).toBeInViewport({ ratio: 1 })
      expect(await rectsOf(placed)).toEqual(before)
      await expectAtTopOf(banner, gameLog(page))
      for (const other of others) expect(await overlapOf(banner, other)).toBeLessThanOrEqual(0)

      await dismissOf(banner).click()
      await expect(banner).toHaveCount(0)
      expect(await rectsOf(placed)).toEqual(before)
    })

    test('게임: 거절은 로그에만 남고 다른 요소는 그대로다', async ({ page }) => {
      const { send } = await open(page, viewport, ENTRY)
      const placed = [...uncovered(page, viewport), gameLog(page)]
      const before = await rectsOf(placed)

      send(REJECTED)
      await expect(gameLog(page).getByText(REJECTED_TEXT)).toBeInViewport({ ratio: 1 })
      expect(await rectsOf(placed)).toEqual(before)
      await expect(banners(page)).toHaveCount(0)
      await expect(button(page, '닫기')).toHaveCount(0)
    })

    test('진입 화면: 오류가 머리글 바로 아래에 겹치고 캐릭터 줄은 그대로다', async ({ page }) => {
      const { send } = await open(page, viewport, SELECTING)
      const placed = [page.getByRole('listitem'), page.getByRole('main')]
      const before = await rectsOf(placed)

      send(ERROR)
      const banner = banners(page)
      await expect(banner).toBeInViewport({ ratio: 1 })
      expect(await rectsOf(placed)).toEqual(before)
      await expectAtTopOf(banner, page.getByRole('main'))
      const header = page.getByRole('banner')
      const { y, height } = await rectOf(header)
      near((await rectOf(banner)).y, y + height)
      const headerButtons = await header.getByRole('button').all()
      expect(headerButtons.length).toBeGreaterThan(0)
      for (const it of headerButtons) {
        expect(await overlapOf(banner, it)).toBeLessThanOrEqual(0)
        await it.click({ trial: true })
      }

      await dismissOf(banner).click()
      await expect(banner).toHaveCount(0)
      expect(await rectsOf(placed)).toEqual(before)
    })

    for (const [kind, error] of [
      ['짧은', STICKY],
      ['긴', LONG_ERROR],
    ] as const) {
      test(`${kind} 오류와 로그아웃 실패가 칸을 나눠 쓰고 둘 다 닫힌다`, async ({ page }) => {
        const { send } = await open(page, viewport, ENTRY)
        await page.route('**/auth/session', (route) =>
          route.request().method() === 'DELETE' ? route.fulfill({ status: 500 }) : route.fallback(),
        )
        send(error)
        // 좁은 화면에서는 `설정` 패널에 있고, 누르면 패널이 닫혀 배너를 가리지 않는다.
        if (viewport.width <= NARROW_WIDTH) await openSettings(page)
        await button(page, '로그아웃').click()
        await expect(banners(page)).toHaveCount(2)
        const [logout, failure] = [banners(page).nth(0), banners(page).nth(1)]
        await expect(logout).toContainText(LOGOUT_FAILED)

        const [top, bottom] = [await rectOf(logout), await rectOf(failure)]
        await expectAtTopOf(logout, gameLog(page))
        expect(top.y + top.height).toBeLessThanOrEqual(bottom.y + 0.5)
        expect(top.height + bottom.height).toBeLessThanOrEqual(
          (await rectOf(gameLog(page))).height + 0.5,
        )

        await dismissOf(failure).click({ trial: true })
        await dismissOf(logout).click()
        await expect(banners(page)).toHaveCount(1)
        await expect(banners(page)).not.toContainText(LOGOUT_FAILED)
        await dismissOf(banners(page)).click()
        await expect(banners(page)).toHaveCount(0)
      })
    }
  })
}

test('넓은 화면의 지도: 오류가 조작 줄 아래에 겹치고 지도의 크기와 버튼은 그대로다', async ({
  page,
}) => {
  const { game } = await openMap(page)
  const frame = mapFrame(page)
  const tools = frame.getByRole('group', { name: '지도 조작' })
  const placed = [frame, tools, picture(page)]
  const before = await rectsOf(placed)

  game.send(ERROR)
  const banner = frame.getByRole('alert')
  await expect(banner).toBeInViewport({ ratio: 1 })
  await expect(banners(page)).toHaveCount(1)
  expect(await rectsOf(placed)).toEqual(before)
  await expectAtTopOf(banner, picture(page))
  const { y, height } = await rectOf(tools)
  near((await rectOf(banner)).y, y + height)
  for (const it of [
    button(frame, '닫기').first(),
    tools.getByRole('combobox'),
    ...(await tools.getByRole('button').all()),
  ]) {
    expect(await overlapOf(banner, it)).toBeLessThanOrEqual(0)
    await it.click({ trial: true })
  }

  await dismissOf(banner).click()
  await expect(banner).toHaveCount(0)
  await expect(frame).toBeVisible()
  expect(await rectsOf(placed)).toEqual(before)
})

test('넓은 화면의 지도: 거절이 붉지 않은 안내로 겹치고 지도의 크기는 그대로다', async ({
  page,
}) => {
  const { game } = await openMap(page)
  const placed = [mapFrame(page), picture(page)]
  const before = await rectsOf(placed)

  game.send(REJECTED)
  const notice = mapFrame(page).getByText(REJECTED_TEXT).locator('xpath=../..')
  await expect(notice).toBeInViewport({ ratio: 1 })
  await expect(banners(page)).toHaveCount(0)
  expect(await rectsOf(placed)).toEqual(before)
  await expectAtTopOf(notice, picture(page))
  await expectNoticeColors(notice)

  await dismissOf(notice).click()
  await expect(notice).toHaveCount(0)
  expect(await rectsOf(placed)).toEqual(before)
})

test('진입 화면: 거절이 붉지 않은 안내로 겹치고 캐릭터 줄은 그대로다', async ({ page }) => {
  const { send } = await open(page, PHONE, SELECTING)
  const placed = [page.getByRole('listitem'), page.getByRole('main')]
  const before = await rectsOf(placed)

  send(REJECTED)
  const notice = banners(page)
  await expect(notice).toContainText(REJECTED_TEXT)
  expect(await rectsOf(placed)).toEqual(before)
  await expectAtTopOf(notice, page.getByRole('main'))
  await expectNoticeColors(notice)

  await dismissOf(notice).click()
  await expect(notice).toHaveCount(0)
})

for (const [name, viewport] of [SCREENS[0], SCREENS[3]]) {
  test(`${name}: 긴 오류를 키보드로 끝까지 읽는 동안 \`닫기\`가 보이고 Enter로 닫힌다`, async ({
    page,
  }) => {
    const { send } = await open(page, viewport, ENTRY)
    send(LONG_ERROR)
    const banner = banners(page)
    const dismiss = dismissOf(banner)
    await expect(banner).toBeVisible()
    expect(await hiddenLastLine(banner)).toBeGreaterThan(0)
    await dismiss.focus()

    // 낮은 칸에서는 여러 번 눌러야 끝에 닿는다.
    await expect
      .poll(
        async () => {
          await expect(dismiss).toBeInViewport({ ratio: 0.98 })
          await page.keyboard.press('PageDown')
          return hiddenLastLine(banner)
        },
        { intervals: [100] },
      )
      .toBeLessThanOrEqual(0.5)
    await expect(dismiss).toBeInViewport({ ratio: 0.98 })
    await expect(dismiss).toBeFocused()

    await page.keyboard.press('Enter')
    await expect(banner).toHaveCount(0)
  })
}

test('넓고 낮은 화면에서 글을 쓰는 동안에도 두 배너가 보이고 둘 다 닫힌다', async ({ page }) => {
  const { send } = await open(page, { width: 1440, height: 400 }, ENTRY)
  await page.route('**/auth/session', (route) =>
    route.request().method() === 'DELETE' ? route.fulfill({ status: 500 }) : route.fallback(),
  )
  send(STICKY)
  await button(page, '로그아웃').click()
  await expect(banners(page)).toHaveCount(2)
  send({ type: 'mail:composing', recipient: '나래' })
  await expect(page.getByRole('textbox', { name: '내용' })).toBeVisible()
  await expect(button(page, '보내기')).toBeInViewport({ ratio: 1 })

  for (const banner of await banners(page).all()) {
    expect((await rectOf(banner)).height).toBeGreaterThanOrEqual(30)
  }
  for (const left of [1, 0]) {
    await dismissOf(banners(page).first()).click()
    await expect(banners(page)).toHaveCount(left)
  }
})

/** 글 칸의 마지막 줄이 버튼 줄 뒤에 가린 높이. 0 이하이면 다 보인다. */
async function lastLineBehindButtons(body: Locator, send: Locator): Promise<number> {
  const bottom = await body.evaluate((el: HTMLTextAreaElement) => {
    const { borderTopWidth, paddingTop, lineHeight } = getComputedStyle(el)
    const lines = el.value.split('\n').length * parseFloat(lineHeight)
    const start = el.getBoundingClientRect().top + parseFloat(borderTopWidth)
    return start + parseFloat(paddingTop) + lines - el.scrollTop
  })
  return bottom - (await rectOf(send)).y
}

for (const height of [400, 500]) {
  test(`넓고 낮은 1440×${height}에서 게시글을 길게 써도 치는 줄이 버튼 뒤에 가리지 않는다`, async ({
    page,
  }) => {
    const { send } = await open(page, { width: 1440, height }, ENTRY)
    send({ type: 'board:composing' })
    const body = page.getByRole('textbox', { name: '내용' })
    await body.focus()

    for (let line = 1; line <= 8; line += 1) {
      await page.keyboard.type(`${line === 1 ? '' : '\n'}${line}번째 줄`)
      await expect
        .poll(() => lastLineBehindButtons(body, button(page, '올리기')))
        .toBeLessThanOrEqual(0.5)
    }
  })
}

const scrollTopOf = (page: Page) => gameLog(page).evaluate((el) => el.scrollTop)
const bottomDistance = (page: Page) =>
  gameLog(page).evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight)

/** 바닥을 떠난 것을 화면이 안 뒤에 온 글만 새 글로 센다. */
const scrollUp = (page: Page) =>
  gameLog(page).evaluate(
    (el) =>
      new Promise<void>((resolve) => {
        el.addEventListener('scroll', () => requestAnimationFrame(() => resolve()), { once: true })
        el.scrollTop -= 300
      }),
  )

test('`전투` 탭에서 올려 읽는 중에 오류가 떠도 읽던 자리, 새 글의 수, 초점이 그대로다', async ({
  page,
}) => {
  const { send } = await open(page, DESKTOP, ENTRY)
  await button(page, '전투').click()
  await gameLog(page).focus()
  await scrollUp(page)
  send(HIT)
  await expect(newLines(page)).toBeVisible()
  const before = { top: await scrollTopOf(page), label: await newLines(page).textContent() }

  send(ERROR)
  await expect(banners(page)).toBeVisible()

  expect({ top: await scrollTopOf(page), label: await newLines(page).textContent() }).toEqual(
    before,
  )
  await expect(gameLog(page)).toBeFocused()

  // 배너가 없는 자리의 휠은 로그가 받는다.
  await gameLog(page).hover()
  await page.mouse.wheel(0, -100)
  await expect.poll(() => scrollTopOf(page)).toBeLessThan(before.top)
})

test('바닥을 따라가던 로그는 오류가 떠도 바닥에 남고 입력줄의 초점도 그대로다', async ({
  page,
}) => {
  const { send } = await open(page, DESKTOP, ENTRY)
  await input(page).focus()

  send(ERROR)
  await expect(banners(page)).toBeVisible()

  await expect(gameLog(page).getByText('잠시 뒤 다시 하세요.')).toBeInViewport({ ratio: 1 })
  expect(await bottomDistance(page)).toBeLessThanOrEqual(1)
  await expect(input(page)).toBeFocused()
})

for (const tab of ['전투', '대화']) {
  test(`\`${tab}\` 탭에서 올려 읽는 중에 온 거절은 새 글 하나로 센다`, async ({ page }) => {
    const { send } = await open(page, DESKTOP, ENTRY)
    for (let index = 0; index < 80; index += 1) send(SAID)
    await button(page, tab).click()
    await expect(gameLog(page).getByRole('listitem')).toHaveCount(80)
    await scrollUp(page)
    const top = await scrollTopOf(page)
    await expect(newLines(page)).toHaveCount(0)

    send(REJECTED)

    await expect(newLines(page)).toHaveText('새 글 1개 · 맨 아래로')
    expect(await scrollTopOf(page)).toBe(top)
    await newLines(page).click()
    await expect(gameLog(page).getByText(REJECTED_TEXT)).toBeInViewport({ ratio: 1 })
  })
}
