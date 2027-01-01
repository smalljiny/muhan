import { expect, test, type Page } from '@playwright/test'
import type { ServerEvent } from 'shared/protocol'

import { inventorySnapshotEvent, makeItemView } from '../src/test/inventoryFixtures.testutil'
import { makeRoom, roomEvent } from '../src/test/roomFixtures.testutil'
import { serveGame } from './fakeGameServer'
import { centerOf } from './regionMapScreen'
import { pickMenu } from './screenFit'
import { pause } from './touchPress'

// 터치 화면의 소지품 패널에서 `마셔`를 이어 두드리는 e2e — 물약이 없어진 뒤 누르던 자리에 어느 행이 오는지는 실제 배치가
// 정해 jsdom이 모른다. 게임 소켓은 가짜 서버다.

const PHONE = { width: 390, height: 664 }

// 패널은 화면 아래에 붙는다. 내용이 짧으면 첫 행이 없어질 때 다음 행이 올라오지 않으므로, 넘치도록 물약을 많이 둔다.
// 이름의 길이가 같아 행의 높이도 같다.
const FIRST = '빨간 물약'
const POTIONS = [
  FIRST,
  '파란 물약',
  '노란 물약',
  '하얀 물약',
  '검은 물약',
  '푸른 물약',
  '붉은 물약',
  '맑은 물약',
  '흐린 물약',
  '묽은 물약',
].map((name, i) => makeItemView({ id: `p${String(i + 1)}`, name, useVerb: 'drink' }))
// 스탯은 보내지 않는다. 한 줄의 대기 문구로 남아 첫 행이 스크롤 없이 보인다.
const ENTRY: readonly ServerEvent[] = [
  { type: 'session:entered', characterId: 'c1' },
  roomEvent(makeRoom()),
  inventorySnapshotEvent('entry', POTIONS),
]
const drink = (objectId: string) => ({ type: 'item:drink', objectId })
/** 첫 물약이 없어진 뒤에 더 누르는 수. */
const MORE = 10

test.use({ hasTouch: true })

/** 내용이 패널보다 길고 스크롤은 맨 위에 있다. */
async function expectOverflowsAtTop(page: Page): Promise<void> {
  const { hidden, top } = await page
    .locator('#self-panel')
    .evaluate((it) => ({ hidden: it.scrollHeight - it.clientHeight, top: it.scrollTop }))
  expect(hidden).toBeGreaterThan(0)
  expect(top).toBe(0)
}

/** 소지품 패널을 열어 첫 물약의 `마셔` 자리를 잰다. frames에는 마신 것만 담는다. */
async function enter(page: Page) {
  const server = await serveGame(page, ENTRY, ({ type }) => type === 'item:drink')
  await page.setViewportSize(PHONE)
  await page.goto('/')
  await page.evaluate(() => document.fonts.ready)
  await pickMenu(page, '소지품')
  const first = page
    .locator('#self-panel li')
    .filter({ hasText: FIRST })
    .getByRole('button', { name: '마셔' })
  await expect(first).toBeEnabled()
  await expect(first).toBeInViewport({ ratio: 1 })
  await expectOverflowsAtTop(page)
  return { ...server, spot: await centerOf(first) }
}

/**
 * 같은 자리에 온 것을 100ms마다 누른다. 첫 물약의 행이 없어진 뒤 more번을 더 누르면 끝내고, 모두 100번을 넘지 않는다.
 * 누른 버튼의 글과 그 행의 글을 없어지기 전과 뒤로 나눠 돌려준다. 페이지 안에서 두드리는 까닭은
 * exitTapGuard.spec.ts와, detail이 1인 까닭은 pressTwice와 같다.
 */
const drum = (page: Page, spot: Readonly<{ x: number; y: number }>) =>
  page.evaluate(
    async ({ x, y, first, more }) => {
      const pressOnce = () => {
        const target = document.elementFromPoint(x, y)
        const pressed = {
          label: target?.closest('button')?.textContent,
          row: target?.closest('li')?.textContent,
        }
        const click = new MouseEvent('click', {
          bubbles: true,
          cancelable: true,
          detail: 1,
          clientX: x,
          clientY: y,
        })
        target?.dispatchEvent(click)
        return pressed
      }
      const isFirstLeft = () =>
        [...document.querySelectorAll('#self-panel li')].some((row) =>
          row.textContent.includes(first),
        )
      const before: ReturnType<typeof pressOnce>[] = []
      const after: ReturnType<typeof pressOnce>[] = []
      while (after.length < more && before.length + after.length < 100) {
        const presses = isFirstLeft() ? before : after
        presses.push(pressOnce())
        await new Promise((done) => setTimeout(done, 100))
      }
      return { before, after }
    },
    { ...spot, first: FIRST, more: MORE },
  )

test('누르던 자리로 온 다른 물약의 마셔는 이어 두드려도 나가지 않고, 쉰 뒤에 누르면 나간다', async ({
  page,
}) => {
  const { frames, send, spot } = await enter(page)
  const drumming = drum(page, spot)
  await expect.poll(() => frames.length).toBeGreaterThan(0)
  send({ type: 'inventory:removed', ids: ['p1'] })
  const { before, after } = await drumming

  await expectOverflowsAtTop(page)
  const next = { label: '마셔', row: '파란 물약 버려 마셔' }
  expect(after).toEqual(Array.from({ length: MORE }, () => next))
  const sent = before.map(() => drink('p1'))
  await expect.poll(() => frames).toEqual(sent)

  // `p2`의 `마셔`가 막힌 것임을, 쉬었다가 같은 자리를 눌러 확인한다.
  await pause(page)
  await page.touchscreen.tap(spot.x, spot.y)
  await expect.poll(() => frames).toEqual([...sent, drink('p2')])
})
