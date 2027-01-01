import { expect, test, type Page } from '@playwright/test'
import type { ServerEvent } from 'shared/protocol'

import { TEXT_SIZES } from '../src/components/textSizeStorage'
import { makeRoom, roomEvent } from '../src/test/roomFixtures.testutil'
import { brokenText } from './brokenText'
import { serveGame } from './fakeGameServer'
import { near } from './regionMapScreen'
import { DESKTOP, rectOf, saveTextSize } from './screenFit'
import { expectTouchable, pause, pressTwice } from './touchPress'

// 받은 편지의 `편지 지우기`와 묻는 줄 e2e — 묻는 줄이 넘치지 않는지, `지우기`가 `편지 지우기`의 아래에 오지 않는지, 로그의
// 어디에서 열어도 다 보이는지는 실제 배치가 정해 jsdom이 모른다. 게임 소켓은 가짜 서버다.

const PHONE = { width: 390, height: 664 }
const IDS = ['l1', 'l2', 'l3']
const DELETE_ALL = { type: 'mail:delete', letterIds: IDS }

const said = (text: string): ServerEvent => ({
  type: 'chat:said',
  channel: 'say',
  speakerCharacterId: 'c2',
  speakerName: '가람',
  text,
})
/** 가장 큰 화면에서도 로그가 넘친다. */
const lines = (name: string) => Array.from({ length: 80 }, (_, index) => said(`${name} ${index}번`))
const LETTERS: ServerEvent = {
  type: 'mail:letters',
  letters: IDS.map((id) => ({ id, sender: '나래', sentAt: 0, lines: ['안녕'] })),
}
const ENTRY: readonly ServerEvent[] = [
  { type: 'session:entered', characterId: 'c1' },
  roomEvent(makeRoom()),
  ...lines('지난 말'),
  LETTERS,
]

const gameLog = (page: Page) => page.getByRole('log', { name: '기록' })
const askLine = (page: Page) => gameLog(page).getByRole('group', { name: '편지 지우기' })
const button = (page: Page, name: string) =>
  gameLog(page).getByRole('button', { name, exact: true })
const scrollTop = (page: Page) => gameLog(page).evaluate((el) => el.scrollTop)
/** 크기 알림과 scroll 이벤트가 처리될 때까지 기다린다. */
const settle = (page: Page) =>
  page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve(undefined))),
      ),
  )

async function enter(
  page: Page,
  viewport: typeof PHONE,
  events: readonly ServerEvent[] = ENTRY,
): Promise<readonly unknown[]> {
  const { frames } = await serveGame(page, events, ({ type }) => type.startsWith('mail:'))
  await page.setViewportSize(viewport)
  await page.goto('/')
  await expect(button(page, '편지 지우기')).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  await settle(page)
  return frames
}

/** 묻는 줄이 위아래로 모두 로그 칸 안에 있다. */
async function expectLineShown(page: Page): Promise<void> {
  const log = await rectOf(gameLog(page))
  const line = await rectOf(askLine(page))
  expect(line.y).toBeGreaterThanOrEqual(log.y - 1)
  expect(line.y + line.height).toBeLessThanOrEqual(log.y + log.height + 1)
}

/** `편지 지우기`의 아래쪽이 로그 칸의 아래쪽에서 gap만큼 위에 오게 올린다. */
async function placeButton(page: Page, gap: number): Promise<number> {
  const log = await rectOf(gameLog(page))
  const { y, height } = await rectOf(button(page, '편지 지우기'))
  const move = y + height - (log.y + log.height - gap)
  await gameLog(page).evaluate((el, by) => {
    el.scrollTop += by
  }, move)
  await settle(page)
  return scrollTop(page)
}

test.describe('터치 화면', () => {
  test.use({ hasTouch: true })

  test('폭 390px: 편지 지우기로는 나가지 않고, 이어서 지우기를 누르면 보인 편지의 id가 모두 나간다', async ({
    page,
  }) => {
    const frames = await enter(page, PHONE)
    await expectTouchable(button(page, '편지 지우기'))
    await button(page, '편지 지우기').tap()
    await expect(askLine(page)).toContainText('위의 편지 3통을 지울까요? 되살릴 수 없습니다.')
    await pause(page)
    expect(frames).toEqual([])

    await expectTouchable(button(page, '그만두기'))
    await expectTouchable(button(page, '지우기'))
    await button(page, '지우기').tap()

    await expect.poll(() => frames).toEqual([DELETE_ALL])
    await expect(askLine(page)).toHaveCount(0)
    await expect(gameLog(page).locator('[data-command]').last()).toBeInViewport({ ratio: 1 })
  })

  for (const { id: size, label } of TEXT_SIZES) {
    test(`폭 390px, 글자 크기 ${label}: 편지 지우기를 같은 자리에서 이어 두드려도 나가지 않는다`, async ({
      page,
    }) => {
      await saveTextSize(page, size)
      const frames = await enter(page, PHONE)
      const { x, y, width, height } = await rectOf(button(page, '편지 지우기'))

      await pressTwice(page, { x: x + width - 2, y: y + height / 2 })
      await pressTwice(page, { x: x + width - 2, y: y + height / 2 })

      await expect(askLine(page)).toBeVisible()
      expect(frames).toEqual([])
    })
  }
})

for (const { id: size, label } of TEXT_SIZES) {
  for (const viewport of [PHONE, DESKTOP]) {
    const screen = `폭 ${String(viewport.width)}px, 글자 크기 ${label}`

    test(`${screen}: 묻는 줄이 넘치지 않고 지우기가 편지 지우기의 아래에 오지 않는다`, async ({
      page,
    }) => {
      await saveTextSize(page, size)
      await enter(page, viewport)
      await button(page, '편지 지우기').press('Enter')
      await expectLineShown(page)

      const line = await rectOf(askLine(page))
      const ask = await rectOf(button(page, '편지 지우기'))
      const remove = await rectOf(button(page, '지우기'))
      const cancel = await rectOf(button(page, '그만두기'))
      expect(remove.x).toBeGreaterThanOrEqual(ask.x + ask.width)
      expect(cancel.x).toBeGreaterThanOrEqual(remove.x + remove.width)
      near(cancel.y, remove.y)
      // 오른쪽 여백은 왼쪽의 `편지 지우기`와 같거나 더 좁다.
      expect(line.x + line.width - (cancel.x + cancel.width)).toBeLessThanOrEqual(
        ask.x - line.x + 1,
      )

      expect(await brokenText(gameLog(page))).toEqual([])
      for (const it of [page.locator('html'), gameLog(page), askLine(page)]) {
        expect(await it.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
      }
    })

    test(`${screen}: 위로 올려 둔 자리에서 열면 가려진 만큼만 내려 묻는 줄이 모두 보인다`, async ({
      page,
    }) => {
      await saveTextSize(page, size)
      await enter(page, viewport, [...ENTRY, ...lines('이어진 말')])
      const before = await placeButton(page, 4)
      await button(page, '편지 지우기').press('Enter')
      await settle(page)

      await expectLineShown(page)
      const log = await rectOf(gameLog(page))
      const line = await rectOf(askLine(page))
      near(line.y + line.height, log.y + log.height)
      expect(await scrollTop(page)).toBeGreaterThan(before)

      await button(page, '그만두기').press('Enter')
      const shown = await placeButton(page, 200)
      await button(page, '편지 지우기').press('Enter')
      await settle(page)
      await expectLineShown(page)
      expect(await scrollTop(page)).toBe(shown)
    })
  }
}
