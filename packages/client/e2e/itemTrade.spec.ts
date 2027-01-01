import { expect, test, type Locator, type Page } from '@playwright/test'
import type { ServerEvent } from 'shared/protocol'

import { TEXT_SIZES } from '../src/components/textSizeStorage'
import { inventorySnapshotEvent, makeItemView } from '../src/test/inventoryFixtures.testutil'
import { makeRoom, roomEvent } from '../src/test/roomFixtures.testutil'
import { brokenText } from './brokenText'
import { serveGame } from './fakeGameServer'
import { near } from './regionMapScreen'
import { DESKTOP, pickMenu, rectOf, saveTextSize } from './screenFit'
import { expectTouchable, pause } from './touchPress'

// 전당포와 수리점의 소지품 패널 e2e — 행의 버튼과 묻는 줄이 패널 밖으로 넘치지 않는지, 값이 와도 `그만두기`가 옮겨지지
// 않는지는 실제 배치가 정해 jsdom이 모른다. 게임 소켓은 가짜 서버다.

type Facility = 'pawn' | 'repair'

const PHONE = { width: 390, height: 664 }
const LONG_NAME = '오래된 바닷가 절벽 아래에서 건져 올린 용사의 녹슨 강철 장검'
/** 이름이 짧은 묶음과 긴 물건. 둘 다 버튼이 셋이다. */
const ROWS = [
  { name: '단검', text: '단검 2개', objectId: 'd1' },
  { name: LONG_NAME, text: LONG_NAME, objectId: 'l1' },
] as const
const INVENTORY = inventorySnapshotEvent(
  'entry',
  [
    { id: 'd1', name: '단검' },
    { id: 'd2', name: '단검' },
    { id: 'l1', name: LONG_NAME },
  ].map((it) => makeItemView({ ...it, equipVerb: 'wield' })),
)
const SALE = { pawn: '팔아', repair: '수리' } as const

const roomOf = (facility: Facility) => roomEvent(makeRoom({ services: [facility] }))
const shop = (action: string, objectId: string) => ({ type: 'item:shop', action, objectId })
const valued = (objectId: string, valueKind: Facility, amount: number): ServerEvent => ({
  type: 'shop:result',
  action: 'value',
  item: '단검',
  amount,
  valueKind,
  objectId,
})

const rowOf = (page: Page, text: string) =>
  page.locator('#self-panel li').filter({ hasText: new RegExp(`^${text}`) })
const press = (root: Locator, name: string) => root.getByRole('button', { name, exact: true })

async function enter(page: Page, facility: Facility, viewport: typeof PHONE) {
  const server = await serveGame(
    page,
    [{ type: 'session:entered', characterId: 'c1' }, roomOf(facility), INVENTORY],
    ({ type }) => type.startsWith('item:'),
  )
  await page.setViewportSize(viewport)
  await page.goto('/')
  await page.evaluate(() => document.fonts.ready)
  if (viewport === PHONE) await pickMenu(page, '소지품')
  return server
}

/** 행의 글과 버튼, 묻는 줄이 모두 행의 안쪽에 있고 패널이 가로로 넘치지 않는다. */
async function expectInside(page: Page, row: Locator) {
  const panel = page.locator('#self-panel')
  const outer = await rectOf(row)
  const parts = await row.locator('span, button').all()
  for (const part of parts) {
    const { x, y, width, height } = await rectOf(part)
    expect(x).toBeGreaterThanOrEqual(outer.x)
    expect(y).toBeGreaterThanOrEqual(outer.y)
    expect(x + width).toBeLessThanOrEqual(outer.x + outer.width)
    expect(y + height).toBeLessThanOrEqual(outer.y + outer.height)
  }
  expect(await brokenText(row)).toEqual([])
  expect(await panel.evaluate((it) => it.scrollWidth - it.clientWidth)).toBe(0)
}

test.describe('터치 화면', () => {
  test.use({ hasTouch: true })

  for (const facility of ['pawn', 'repair'] as const) {
    test(`폭 390px, ${facility}: 가치를 탭해 값을 보고 ${SALE[facility]}를 탭하면 그 물건 하나만 나간다`, async ({
      page,
    }) => {
      const { frames, send } = await enter(page, facility, PHONE)
      const row = rowOf(page, '단검')
      await expectTouchable(press(row, '가치'))
      await press(row, '가치').tap()
      await expect.poll(() => frames).toEqual([shop('value', 'd1')])
      await expect(row.getByText('값을 묻는 중…')).toBeVisible()
      await expect(press(row, SALE[facility])).toHaveCount(0)

      send(valued('d1', facility, 50))
      await expect(row.getByText(/50냥/)).toBeVisible()
      await pause(page)
      await expectTouchable(press(row, '그만두기'))
      await expectTouchable(press(row, SALE[facility]))
      await press(row, SALE[facility]).tap()

      const action = facility === 'pawn' ? 'sell' : 'repair'
      await expect.poll(() => frames).toEqual([shop('value', 'd1'), shop(action, 'd1')])
      await expect(row.getByRole('group')).toHaveCount(0)
    })
  }
})

for (const { id: size, label } of TEXT_SIZES) {
  for (const viewport of [PHONE, DESKTOP]) {
    for (const facility of ['pawn', 'repair'] as const) {
      test(`폭 ${String(viewport.width)}px, 글자 크기 ${label}, ${facility}: 행과 묻는 줄이 패널 안에 있고 그만두기가 옮겨지지 않는다`, async ({
        page,
      }) => {
        await saveTextSize(page, size)
        const { send } = await enter(page, facility, viewport)
        for (const { text, objectId } of ROWS) {
          const row = rowOf(page, text)
          await expect(press(row, '가치')).toBeVisible()
          await expectInside(page, row)
          if (viewport === PHONE) {
            const drop = await rectOf(press(row, '버려'))
            for (const name of ['무장', '가치']) near((await rectOf(press(row, name))).y, drop.y)
          }
          // 키보드로 눌러, 앞 행을 누른 자리와 가까워도 막히지 않는다.
          await press(row, '가치').press('Enter')
          await expect(row.getByText('값을 묻는 중…')).toBeVisible()
          await expectInside(page, row)
          const before = await rectOf(press(row, '그만두기'))

          send(valued(objectId, facility, 1234567))
          await expect(press(row, SALE[facility])).toBeVisible()
          await expectInside(page, row)
          near((await rectOf(press(row, '그만두기'))).x, before.x)
        }
      })
    }
  }
}
