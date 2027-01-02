import { expect, test, type Locator, type Page } from '@playwright/test'
import type { ServerEvent } from 'shared/protocol'

import { makeRoom, roomEvent } from '../src/test/roomFixtures.testutil'
import { makeStats, statsEvent } from '../src/test/statsFixtures.testutil'
import { brokenText } from './brokenText'
import { serveGame } from './fakeGameServer'
import { centerOf } from './regionMapScreen'
import { expectPressable, MIN_TOUCH_HEIGHT, NARROW_PHONE, openSettings, rectOf } from './screenFit'
import { expectTouchable, FADE_PX, pause, pressTwice } from './touchPress'

// 터치 화면의 자주 쓰는 명령 e2e — `도망`과 `공격`이 밀리지 않는지, 줄을 밀어 모두 누를 수 있는지, 새로 고쳐도 남는지,
// `설정` 패널의 끝까지 닿는지는 jsdom이 모른다. 게임 소켓은 가짜 서버다.

const PHONE = { width: 390, height: 664 }
const VIEWPORTS = [NARROW_PHONE, PHONE] as const
type Viewport = (typeof VIEWPORTS)[number]

const STORAGE_KEY = 'muhan:favoriteCommands:c1:v1'
const FULL = '다섯 개까지 넣을 수 있습니다'

const ENTRY: readonly ServerEvent[] = [
  { type: 'session:entered', characterId: 'c1' },
  roomEvent(makeRoom()),
  statsEvent(makeStats()),
]
const FIGHT: ServerEvent = { type: 'combat:state', fighting: true, opponentIds: ['m1'] }

const LOOT = '모두 주워'
const LOOT_FRAME = { type: 'item:get', all: true }
const LONG_TARGET = '낡은가죽주머니를아주길게적은이름'
const LONG = `${LONG_TARGET} 봐`
/** 넣은 차례의 명령과 그 명령이 보내는 것. */
const FIVE = [
  [LOOT, LOOT_FRAME],
  ['회복수 마셔', { type: 'item:drink', target: '회복수' }],
  [LONG, { type: 'info:query', action: 'look', target: LONG_TARGET }],
  ['누구', { type: 'info:query', action: 'who', long: false }],
  ['장비', { type: 'equipment:list' }],
] as const

test.use({ hasTouch: true })

const buttonOf = (scope: Page | Locator, name: string) =>
  scope.getByRole('button', { name, exact: true })
const bar = (page: Page) => page.getByRole('group', { name: '이어 쓸 말' })
const fleeButton = (page: Page) => buttonOf(bar(page), '도망')
const attackButton = (page: Page) => buttonOf(bar(page), '들쥐 공격')

async function expectEntered(page: Page): Promise<void> {
  await expect(fleeButton(page)).toBeEnabled()
  await page.evaluate(() => document.fonts.ready)
}

async function enter(page: Page, viewport: Viewport) {
  const server = await serveGame(page, ENTRY)
  await page.setViewportSize(viewport)
  await page.goto('/')
  await expectEntered(page)
  return server
}

async function reload(page: Page): Promise<void> {
  await page.reload()
  await expectEntered(page)
}

/** 다섯 개를 저장하고 새로 고친다. addInitScript는 새로 고칠 때마다 돌아 지워진 것을 감추므로 쓰지 않는다. */
async function reloadWithFive(page: Page): Promise<void> {
  const value = JSON.stringify({ commands: FIVE.map(([text]) => text) })
  await page.evaluate(([key, stored]) => localStorage.setItem(key, stored), [
    STORAGE_KEY,
    value,
  ] as const)
  await reload(page)
  for (const [text] of FIVE) await expect(buttonOf(bar(page), text)).toBeAttached()
}

/** `입력`을 열어 명령을 차례로 보내고 닫는다. */
async function type(page: Page, lines: readonly string[]): Promise<void> {
  await buttonOf(page, '입력').tap()
  const input = page.getByRole('textbox', { name: '명령' })
  for (const line of lines) {
    await input.fill(line)
    await input.press('Enter')
    await expect(input).toHaveValue('')
  }
  await pause(page)
  await buttonOf(page, '닫기').tap()
  await expect(fleeButton(page)).toBeVisible()
}

for (const viewport of VIEWPORTS) {
  const width = `${String(viewport.width)}px`

  test(`${width}: 다섯 개를 넣어도 싸우는 중의 도망과 공격이 같은 자리에서 다 보인다`, async ({
    page,
  }) => {
    const { send } = await enter(page, viewport)
    const [flee, attack] = [fleeButton(page), attackButton(page)]
    send(FIGHT)
    await expect(attack).toBeVisible()
    const before = [await rectOf(flee), await rectOf(attack)]

    await reloadWithFive(page)
    send(FIGHT)
    await expect(attack).toBeVisible()

    const [fled, attacked] = [await rectOf(flee), await rectOf(attack)]
    expect([fled, attacked]).toEqual(before)
    for (const target of [flee, attack]) await expect(target).toBeInViewport({ ratio: 1 })
    const line = await rectOf(bar(page))
    expect(attacked.x + attacked.width).toBeLessThanOrEqual(line.x + line.width - FADE_PX)
    expect(await bar(page).evaluate((it) => it.scrollLeft)).toBe(0)
  })

  test(`${width}: 긴 글의 버튼은 글자 크기의 10배를 넘지 않고 접근 이름은 전체 글이다`, async ({
    page,
  }) => {
    await enter(page, viewport)
    await reloadWithFive(page)
    const long = bar(page).getByRole('button').filter({ hasText: LONG_TARGET })
    const { fontSize, cut } = await long.evaluate((it) => ({
      fontSize: parseFloat(getComputedStyle(it).fontSize),
      cut: it.scrollWidth > it.clientWidth,
    }))
    expect((await rectOf(long)).width).toBeLessThanOrEqual(fontSize * 10)
    expect(cut).toBe(true)
    await expect(long).toHaveAccessibleName(LONG)
  })

  test(`${width}: 싸우는 중에 줄을 밀어 다섯 개를 모두 누르고, 이어 누른 것은 한 번만 나간다`, async ({
    page,
  }) => {
    const { frames, send } = await enter(page, viewport)
    await reloadWithFive(page)
    send(FIGHT)
    await expect(attackButton(page)).toBeVisible()
    for (const [text, frame] of FIVE) {
      const button = buttonOf(bar(page), text)
      await button.scrollIntoViewIfNeeded()
      await expectTouchable(button)
      await pause(page)
      const sent = frames.length
      if (text === '회복수 마셔') await pressTwice(page, await centerOf(button))
      else await button.tap()
      await expect.poll(() => frames.slice(sent)).toEqual([frame])
      // 늦게 나가는 프레임이 없는지 본다.
      await pause(page)
      expect(frames.slice(sent)).toEqual([frame])
    }
  })

  test(`${width}: 설정 패널의 모든 넣기와 빼기, 로그아웃과 닫기에 닿는다`, async ({ page }) => {
    await enter(page, viewport)
    // 넣을 것과 후보에 공백 없이 긴 이름을 하나씩 둔다. 80자까지다.
    const wide = (letter: string) => `${letter.repeat(78)} 봐`
    const four = [wide('가'), '첫째 봐', '둘째 봐', '셋째 봐']
    const rest = [wide('나'), ...Array.from({ length: 9 }, (_, index) => `${index + 1}번 봐`)]
    await type(page, [...rest, ...four])
    const panel = await openSettings(page)
    const section = panel.getByRole('region', { name: '자주 쓰는 명령' })
    const [adds, removes] = [/ 넣기$/, / 빼기$/].map((name) =>
      section.getByRole('button', { name }),
    )
    if (adds === undefined || removes === undefined) throw new Error('버튼을 고르지 못했다')
    for (const text of four) {
      // 아래의 행이 그 자리로 오므로, 이어 두드린 것으로 보지 않게 쉰다.
      await pause(page)
      await buttonOf(section, `${text} 넣기`).tap()
      await expect(buttonOf(section, `${text} 빼기`)).toBeVisible()
    }
    await expect(removes).toHaveCount(4)
    await expect(adds).toHaveCount(10)

    for (const button of [...(await removes.all()), ...(await adds.all())]) {
      // 끝에 맞춰 스크롤하면 px로 맞춰져 1px 미만이 잘릴 수 있어 가운데로 옮긴다.
      await button.evaluate((it) => it.scrollIntoView({ block: 'center' }))
      await expectPressable(button)
      expect((await rectOf(button)).height).toBeGreaterThanOrEqual(MIN_TOUCH_HEIGHT)
    }
    for (const name of ['로그아웃', '닫기']) await expectPressable(buttonOf(panel, name))
    expect(await panel.evaluate((it) => it.scrollWidth - it.clientWidth)).toBe(0)
    expect(await brokenText(panel)).toEqual([])

    await expect(section.getByText(FULL)).toHaveCount(0)
    await pause(page)
    await buttonOf(section, '9번 봐 넣기').tap()
    await expect(removes).toHaveCount(5)
    const full = section.getByText(FULL)
    await full.scrollIntoViewIfNeeded()
    await expect(full).toBeInViewport({ ratio: 1 })
    await expectPressable(buttonOf(panel, '로그아웃'))
  })
}

test('쓴 명령을 넣고 누르면 친 것과 같이 나가고, 새로 고친 뒤에도 있다', async ({ page }) => {
  const { frames } = await enter(page, PHONE)
  const favorite = buttonOf(bar(page), LOOT)
  await expect(favorite).toHaveCount(0)
  const before = frames.length
  await type(page, [LOOT])
  await expect.poll(() => frames.slice(before)).toEqual([LOOT_FRAME])

  const panel = await openSettings(page)
  await pause(page)
  await buttonOf(panel, `${LOOT} 넣기`).tap()
  await expect(buttonOf(panel, `${LOOT} 빼기`)).toBeVisible()
  await pause(page)
  await buttonOf(panel, '닫기').tap()
  await expect(panel).toBeHidden()

  await pause(page)
  await favorite.tap()
  await expect.poll(() => frames.slice(before)).toEqual([LOOT_FRAME, LOOT_FRAME])

  await reload(page)
  await expect(favorite).toBeVisible()
  await pause(page)
  const sent = frames.length
  await favorite.tap()
  await expect.poll(() => frames.slice(sent)).toEqual([LOOT_FRAME])
})
