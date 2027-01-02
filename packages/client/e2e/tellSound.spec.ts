import { expect, test, type Page } from '@playwright/test'
import type { ServerEvent } from 'shared/protocol'

import { makeRoom, roomEvent } from '../src/test/roomFixtures.testutil'
import { makeStats, statsEvent } from '../src/test/statsFixtures.testutil'
import { brokenText } from './brokenText'
import { serveGame } from './fakeGameServer'
import { openSettings } from './screenFit'

// 이야기 소리 e2e — 브라우저가 사람의 조작 뒤에 소리를 풀어 주는지와 체크박스의 배치는 jsdom이 모른다. 게임 소켓을 가짜
// 서버로 바꿔 compose 스택과 dev 로그인이 없어도 된다.

const PHONE = { width: 390, height: 844 }
const NARROW_PHONE = { width: 320, height: 640 }
/** 소리 하나는 두 음이다. */
const NOTES = 2
const NOTE_MARK = 'tell-sound-note'

const ENTRY: readonly ServerEvent[] = [
  { type: 'session:entered', characterId: 'c1' },
  roomEvent(makeRoom()),
  statsEvent(makeStats()),
]
const TOLD: ServerEvent = { type: 'chat:told', speakerName: '나래', text: '어디야?' }

const checkbox = (page: Page) => page.getByRole('checkbox', { name: '이야기가 오면 소리 내기' })
const tab = (page: Page, name: RegExp) =>
  page.getByRole('group', { name: '보기' }).getByRole('button', { name })

/** 게임에 들어가 `설정` 패널을 연 화면. 폭은 모두 좁은 화면이다. */
async function enter(page: Page, viewport: { width: number; height: number }) {
  const { send } = await serveGame(page, ENTRY)
  await page.setViewportSize(viewport)
  await page.goto('/')
  await openSettings(page)
  await expect(checkbox(page)).toBeVisible()
  return { send }
}

/** 브라우저가 시작한 음을 performance의 표시로 센다. 페이지를 열기 전에 부른다. */
async function countNotes(page: Page): Promise<() => Promise<number>> {
  await page.addInitScript((mark) => {
    const start = Reflect.get(OscillatorNode.prototype, 'start')
    OscillatorNode.prototype.start = function (when) {
      start.call(this, when)
      performance.mark(mark)
    }
  }, NOTE_MARK)
  return () => page.evaluate((mark) => performance.getEntriesByName(mark).length, NOTE_MARK)
}

test('켜고 `전투` 탭에서 이야기를 받으면 소리가 난다', async ({ page }) => {
  const notes = await countNotes(page)
  const { send } = await enter(page, PHONE)
  await checkbox(page).check()
  // 켤 때 들려주는 소리가 먼저 난다.
  await expect.poll(notes).toBe(NOTES)
  await tab(page, /^전투/).click()
  expect(await notes()).toBe(NOTES)

  send(TOLD)
  await expect.poll(notes).toBe(NOTES * 2)
})

test('껐으면 `전투` 탭에서 이야기를 받아도 소리가 나지 않는다', async ({ page }) => {
  const notes = await countNotes(page)
  const { send } = await enter(page, PHONE)
  await checkbox(page).check()
  await expect.poll(notes).toBe(NOTES)
  await checkbox(page).uncheck()
  await tab(page, /^전투/).click()

  send(TOLD)
  // 소리는 점을 그리는 것과 같은 커밋에서 낸다.
  await expect(tab(page, /^대화/)).toHaveAccessibleName('대화, 안 본 이야기 1개')
  expect(await notes()).toBe(NOTES)
})

test('폭 320px, 더 크게: 체크박스가 가로로 넘치지 않는다', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('muhan:textSize:v1', 'larger'))
  await enter(page, NARROW_PHONE)
  await expect(page.locator('html')).toHaveAttribute('data-text-size', 'larger')
  await checkbox(page).scrollIntoViewIfNeeded()
  await page.evaluate(() => document.fonts.ready)

  const overflow = await checkbox(page).evaluate((input) => {
    const label = input.closest('label')
    const scroller = label?.parentElement
    if (!label || !scroller) throw new Error('체크박스의 칸이 없다')
    return [label, scroller, document.documentElement].map((el) => el.scrollWidth - el.clientWidth)
  })
  expect(overflow).toEqual([0, 0, 0])
  // 연 패널의 뒤에 있는 글이나, 스크롤해도 남는 `닫기`와 겹친 것은 세지 않게 체크박스의 줄만 본다.
  expect(await brokenText(page.locator('label').filter({ has: checkbox(page) }))).toEqual([])
})
