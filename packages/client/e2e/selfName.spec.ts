import { expect, test, type Locator, type Page } from '@playwright/test'

import { TEXT_SIZES, type TextSize } from '../src/components/textSizeStorage'
import { inventorySnapshotEvent } from '../src/test/inventoryFixtures.testutil'
import { makeRoom, roomEvent } from '../src/test/roomFixtures.testutil'
import { makeStats, statsEvent } from '../src/test/statsFixtures.testutil'
import type { StatsState } from '../src/transport/wsClient'
import { brokenText } from './brokenText'
import { serveGame } from './fakeGameServer'
import { DESKTOP, NARROW_PHONE, pickMenu, rectOf, saveTextSize } from './screenFit'

// 왼쪽 패널 맨 위의 이름과 레벨, 직업, 칭호 e2e — 줄이 바뀌는지, 패널이 옆으로 넘치는지는 jsdom이 모른다. 게임 소켓을 가짜
// 서버로 바꾼다.

const SCREENS = [
  ['넓은 화면', DESKTOP],
  ['폭 320px', NARROW_PHONE],
] as const

/** 공백 없는 40자 이름과 35바이트 칭호. 한글은 CSS가 없어도 글자 사이에서 줄이 바뀌므로 영문도 본다. */
const LONG_VALUES = [
  ['한글', '나'.repeat(40), `${'가'.repeat(17)}a`],
  ['영문', 'abcdefghij'.repeat(4), 'W'.repeat(35)],
] as const

/** 재는 값의 소수점 오차. */
const TOLERANCE_PX = 1

/** 게임에 들어가 스탯을 받은 왼쪽 패널. 좁은 화면에서는 메뉴로 연다. */
async function openSelfPanel(
  page: Page,
  viewport: { width: number; height: number },
  size: TextSize,
  overrides: Partial<StatsState> = {},
): Promise<Locator> {
  await serveGame(page, [
    { type: 'session:entered', characterId: 'c1' },
    roomEvent(makeRoom()),
    statsEvent(makeStats(overrides)),
    inventorySnapshotEvent('entry', []),
  ])
  await saveTextSize(page, size)
  await page.setViewportSize(viewport)
  await page.goto('/')
  await expect(page.getByRole('button', { name: '도망', exact: true })).toBeEnabled()
  if (viewport !== DESKTOP) await pickMenu(page, '소지품')
  const panel = page.locator('#self-panel')
  await expect(panel).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  return panel
}

/** 글이 놓인 줄 수. */
const lineCount = (locator: Locator) =>
  locator.evaluate((el) => {
    const range = document.createRange()
    range.selectNodeContents(el)
    return new Set([...range.getClientRects()].map(({ top }) => Math.round(top))).size
  })

for (const [screenName, viewport] of SCREENS) {
  for (const { id, label } of TEXT_SIZES) {
    for (const [script, name, title] of LONG_VALUES) {
      test(`${screenName}, ${label}: 긴 ${script} 이름과 칭호가 잘리거나 패널을 넘지 않는다`, async ({
        page,
      }) => {
        const panel = await openSelfPanel(page, viewport, id, { name, title })

        await expect(panel.getByRole('heading', { name, exact: true })).toBeVisible()
        const classTitle = panel.getByText(`검사 · ${title}`, { exact: true })
        await expect(classTitle).toBeVisible()
        expect(await brokenText(panel)).toEqual([])
        expect(await panel.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0)
        // 직업과 칭호가 통째로 레벨의 아랫줄로 내려간다.
        const levelBox = await rectOf(panel.getByText('레벨 2', { exact: true }))
        const classBox = await rectOf(classTitle)
        expect(classBox.y).toBeGreaterThanOrEqual(levelBox.y + levelBox.height - TOLERANCE_PX)
        expect(Math.abs(classBox.x - levelBox.x)).toBeLessThanOrEqual(TOLERANCE_PX)
      })
    }

    test(`${screenName}, ${label}: 보통 이름은 한 줄이고 레벨과 직업, 칭호도 한 줄이다`, async ({
      page,
    }) => {
      const panel = await openSelfPanel(page, viewport, id)

      const name = panel.getByRole('heading', { name: '나래', exact: true })
      const level = panel.getByText('레벨 2', { exact: true })
      const classTitle = panel.getByText('검사 · 백정', { exact: true })
      for (const text of [name, level, classTitle]) expect(await lineCount(text)).toBe(1)
      const [levelBox, classBox] = [await rectOf(level), await rectOf(classTitle)]
      expect(Math.abs(levelBox.y - classBox.y)).toBeLessThanOrEqual(TOLERANCE_PX)
      expect(levelBox.x + levelBox.width).toBeLessThan(classBox.x)
    })
  }
}
