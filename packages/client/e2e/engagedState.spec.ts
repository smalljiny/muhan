import { expect, test, type Locator, type Page } from '@playwright/test'
import type { ServerEvent } from 'shared/protocol'

import type { TextSize } from '../src/components/textSizeStorage'
import { makeRoom, roomEvent } from '../src/test/roomFixtures.testutil'
import { makeStats, statsEvent } from '../src/test/statsFixtures.testutil'
import { brokenText } from './brokenText'
import { serveGame } from './fakeGameServer'
import { DESKTOP, pickMenu, rectOf, saveTextSize, tokenColor } from './screenFit'

// 싸우는 동안의 표시 e2e — 표시가 나타나거나 사라질 때 버튼이 움직이지 않는지는 jsdom이 모른다. 게임 소켓은 가짜
// 서버다.

const PHONE = { width: 390, height: 664 }

const RAT = { instanceId: 'm1', name: '들쥐', level: 2, unkillable: false }
const CHIEF = { instanceId: 'm2', name: '두목', level: 125, unkillable: false }
/** 이름이 두 줄 이상으로 접힌다. */
const GUARD = {
  instanceId: 'm3',
  name: '성문을 지키는 늙은 청동 갑옷 경비 대장',
  level: 30,
  unkillable: false,
}
const BYSTANDER = { instanceId: 'm4', name: '토끼', level: 1, unkillable: false }
const OPPONENTS = [RAT, CHIEF, GUARD]
const ONE_LINERS = [RAT, CHIEF, BYSTANDER]

const ENTRY: readonly ServerEvent[] = [
  { type: 'session:entered', characterId: 'c1' },
  roomEvent(
    makeRoom({
      occupants: [{ characterId: 'c2', name: '가람' }],
      creatures: [
        ...OPPONENTS,
        BYSTANDER,
        { instanceId: 'm5', name: '촌장', level: 25, unkillable: true },
      ],
    }),
  ),
  statsEvent(makeStats()),
]
const FIGHT: ServerEvent = {
  type: 'combat:state',
  fighting: true,
  opponentIds: OPPONENTS.map(({ instanceId }) => instanceId),
}
const PEACE: ServerEvent = { type: 'combat:state', fighting: false, opponentIds: [] }

test.use({ hasTouch: true })

type Viewport = Readonly<{ width: number; height: number }>

/** 싸움 상태를 모르는 채로 들어간다. */
async function enter(page: Page, viewport: Viewport, size: TextSize) {
  await saveTextSize(page, size)
  const server = await serveGame(page, ENTRY)
  await page.setViewportSize(viewport)
  await page.goto('/')
  await expect(page.getByRole('button', { name: '도망', exact: true })).toBeEnabled()
  await page.evaluate(() => document.fonts.ready)
  return server
}

const roomPanel = (page: Page) => page.locator('div:has(> section[aria-label="방"])')
const monsterRow = (page: Page, { instanceId }: { readonly instanceId: string }) =>
  roomPanel(page).locator(`li[data-instance-id="${instanceId}"]`)
const engagedMarks = (scope: Locator) => scope.getByText('교전 중', { exact: true })

/** 방 패널의 모든 행과 그 직계 자식의 자리와 크기. 버튼만 재면 이름과 레벨 칸의 폭이 바뀐 것을 놓친다. */
const rowRects = (page: Page) =>
  roomPanel(page)
    .locator('li')
    .evaluateAll((rows) =>
      rows.flatMap((row, index) =>
        [row, ...row.children].map((it, part) => {
          const { x, y, width, height } = it.getBoundingClientRect()
          return { of: `${index}번 행의 ${part}번`, x, y, width, height }
        }),
      ),
    )

/** 글자 크기마다 이름이 한 줄인 몬스터 행의 높이. */
for (const [sizeName, size, heights] of [
  ['보통', 'normal', { desktop: 38, phone: 46 }],
  ['크게', 'large', { desktop: 42, phone: 46 }],
  ['더 크게', 'larger', { desktop: 47, phone: 47 }],
] as const) {
  for (const [screenName, viewport, rowHeight] of [
    ['넓은 화면', DESKTOP, heights.desktop],
    ['390px', PHONE, heights.phone],
  ] as const) {
    test(`${screenName}, ${sizeName}: 교전 중이 나타나거나 사라져도 방 패널의 행과 칸이 그대로다`, async ({
      page,
    }) => {
      const { send } = await enter(page, viewport, size)
      if (viewport === PHONE) await pickMenu(page, '방')
      const panel = roomPanel(page)
      await expect(panel).toBeVisible()
      const nameHeight = async (creature: { readonly instanceId: string }) =>
        (await rectOf(monsterRow(page, creature).locator('> span').first())).height
      expect(await nameHeight(GUARD)).toBeGreaterThan(await nameHeight(RAT))
      const calm = await rowRects(page)

      send(FIGHT)
      for (const it of OPPONENTS) await expect(engagedMarks(monsterRow(page, it))).toBeVisible()
      await expect(engagedMarks(panel)).toHaveCount(OPPONENTS.length)
      expect(await rowRects(page)).toEqual(calm)
      for (const it of ONE_LINERS) {
        expect((await rectOf(monsterRow(page, it))).height).toBe(rowHeight)
      }
      const row = monsterRow(page, RAT)
      await expect(engagedMarks(row)).toHaveCSS('color', await tokenColor(page, '--color-danger'))
      await expect(row.getByText('Lv.2', { exact: true })).toHaveCSS(
        'color',
        await tokenColor(page, '--color-text-muted'),
      )
      expect(await brokenText(panel)).toEqual([])

      send(PEACE)
      await expect(engagedMarks(panel)).toHaveCount(0)
      expect(await rowRects(page)).toEqual(calm)
    })
  }
}
