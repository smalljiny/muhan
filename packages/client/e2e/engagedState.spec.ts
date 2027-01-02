import { expect, test, type Locator, type Page } from '@playwright/test'
import type { ServerEvent } from 'shared/protocol'

import type { TextSize } from '../src/components/textSizeStorage'
import { makeRoom, roomEvent } from '../src/test/roomFixtures.testutil'
import { makeSpell, spellsEvent } from '../src/test/spellFixtures.testutil'
import { makeStats, statsEvent } from '../src/test/statsFixtures.testutil'
import { brokenText } from './brokenText'
import { serveGame } from './fakeGameServer'
import { DESKTOP, openMenu, pickMenu, rectOf, saveTextSize, tokenColor } from './screenFit'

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
/** 보이지 않는 상대하고만 싸운다. 마신 약이 없어 추천 줄에 싸움 버튼이 더해지지 않는다. */
const UNSEEN_FIGHT: ServerEvent = { type: 'combat:state', fighting: true, opponentIds: [] }
const PEACE: ServerEvent = { type: 'combat:state', fighting: false, opponentIds: [] }

test.use({ hasTouch: true })

type Viewport = Readonly<{ width: number; height: number }>

/** 싸움 상태를 모르는 채로 들어간다. */
async function enter(page: Page, viewport: Viewport, size: TextSize) {
  await saveTextSize(page, size)
  const server = await serveGame(page, ENTRY)
  await page.setViewportSize(viewport)
  await page.goto('/')
  await expect(fleeButton(page)).toBeEnabled()
  await page.evaluate(() => document.fonts.ready)
  return server
}

const fleeButton = (page: Page) => page.getByRole('button', { name: '도망', exact: true })
const inputArea = (page: Page) => page.getByRole('main').locator('> :last-child')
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

/** 입력 영역의 윗선이 2px이고 그 색이 토큰의 값이다. */
async function expectTopLine(page: Page, token: string): Promise<void> {
  const area = inputArea(page)
  await expect(area).toHaveCSS('border-top-color', await tokenColor(page, token))
  await expect(area).toHaveCSS('border-top-width', '2px')
}

/** 칸의 내용이 칸을 넘친 크기. */
const overflowOf = (locator: Locator) =>
  locator.evaluate((it) => ({
    x: it.scrollWidth - it.clientWidth,
    y: it.scrollHeight - it.clientHeight,
  }))

const areaLayout = async (page: Page) => ({
  area: await rectOf(inputArea(page)),
  flee: await rectOf(fleeButton(page)),
  areaOverflow: await overflowOf(inputArea(page)),
  pageOverflow: await overflowOf(page.locator('html')),
})

for (const [sizeName, size] of [
  ['보통', 'normal'],
  ['크게', 'large'],
  ['더 크게', 'larger'],
] as const) {
  for (const [screenName, viewport] of [
    ['넓은 화면', DESKTOP],
    ['390px', PHONE],
  ] as const) {
    test(`${screenName}, ${sizeName}: 싸우는 동안 윗선만 붉어지고 입력 영역과 도망이 그대로다`, async ({
      page,
    }) => {
      const { send } = await enter(page, viewport, size)
      await expectTopLine(page, '--color-divider')
      const calm = await areaLayout(page)
      expect(calm.areaOverflow).toEqual({ x: 0, y: 0 })

      send(FIGHT)
      await expectTopLine(page, '--color-danger')
      expect(await areaLayout(page)).toEqual(calm)
      const mark = engagedMarks(inputArea(page))
      await expect(mark).toHaveCount(1)
      // 기준 칸이 입력 영역이 아니면 숨은 글이 영역 밖의 스크롤을 만들 수 있다.
      expect(
        await mark.evaluate(
          (it) => it instanceof HTMLElement && it.offsetParent === it.parentElement,
        ),
      ).toBe(true)

      send(PEACE)
      await expectTopLine(page, '--color-divider')
      await expect(mark).toHaveCount(0)
      expect(await areaLayout(page)).toEqual(calm)
    })
  }
}

type Send = Awaited<ReturnType<typeof enter>>['send']

/** 글쓰기 칸을 열고 그 안의 두 버튼을 돌려준다. */
function openCompose(page: Page, send: Send): Locator {
  send({ type: 'mail:composing', recipient: '나래' })
  return page.getByRole('region', { name: /쓰는 중$/ }).getByRole('button')
}

async function openDrawer(page: Page, send: Send): Promise<Locator> {
  send(spellsEvent(makeSpell()))
  await pickMenu(page, '주문')
  const drawer = page.getByRole('group', { name: '주문 고르기' })
  return drawer.getByRole('button', { name: '닫기', exact: true })
}

const openMenuButtons = async (page: Page) => (await openMenu(page)).getByRole('button')

/** 입력 영역에 글쓰기 칸, 주문 서랍, 메뉴 묶음이 열린 화면. 390×300에서만 내용이 넘쳐 영역이 스크롤한다. */
for (const [name, viewport, open, count, scrolls] of [
  ['글쓰기 칸을 연 390×450', { width: 390, height: 450 }, openCompose, 2, false],
  ['글쓰기 칸을 연 390×300', { width: 390, height: 300 }, openCompose, 2, true],
  ['글쓰기 칸을 연 844×390', { width: 844, height: 390 }, openCompose, 2, false],
  ['주문 서랍을 연 390×664', PHONE, openDrawer, 1, false],
  ['메뉴를 연 390×664', PHONE, openMenuButtons, 6, false],
] as const) {
  test(`${name}: 윗선이 붉어져도 버튼과 입력 영역의 스크롤이 그대로다`, async ({ page }) => {
    const { send } = await enter(page, viewport, 'normal')
    const buttons = await open(page, send)
    await expect(buttons).toHaveCount(count)
    const layout = async () => ({
      ...(await areaLayout(page)),
      buttons: await Promise.all((await buttons.all()).map(rectOf)),
      scrollTop: await inputArea(page).evaluate((it) => it.scrollTop),
    })
    await expectTopLine(page, '--color-divider')
    await inputArea(page).evaluate((it) => it.scrollTo(0, it.scrollHeight))
    const calm = await layout()
    expect(calm.scrollTop > 0).toBe(scrolls)

    send(UNSEEN_FIGHT)
    await expectTopLine(page, '--color-danger')
    await expect(engagedMarks(inputArea(page))).toHaveCount(1)
    expect(await layout()).toEqual(calm)
  })
}
