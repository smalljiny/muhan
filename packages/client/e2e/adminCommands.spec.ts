import { expect, test, type Locator, type Page } from '@playwright/test'
import { CHARACTER_NAME_MAX, CHAT_TEXT_MAX, type ServerEvent } from 'shared/protocol'

import { makeRoom, roomEvent } from '../src/test/roomFixtures.testutil'
import { brokenText } from './brokenText'
import { serveGame } from './fakeGameServer'
import { DESKTOP, NARROW_PHONE } from './screenFit'

// 운영자 공지와 `*누구`의 접속자 표의 배치 e2e — 어디서 줄이 바뀌는지는 jsdom이 모른다. 게임 소켓을 가짜 서버로
// 바꿔 compose 스택과 dev 로그인이 없어도 된다.

type AdminUsers = Extract<ServerEvent, { type: 'admin:result'; kind: 'users' }>
type AdminUser = AdminUsers['users'][number]

/** 세 단이 함께 보이는 가장 좁은 폭. */
const NARROW_DESKTOP = { width: 1081, height: 800 }
const VIEWPORTS = [NARROW_PHONE, NARROW_DESKTOP, DESKTOP]

const MERLIN: AdminUser = {
  name: 'Merlin',
  level: 100,
  class: 11,
  invisible: true,
  room: { roomId: 12345, name: '대장간 뒷골목' },
  idleSeconds: 7_265,
  disconnected: true,
}
const ADMIN_USERS: AdminUsers = {
  type: 'admin:result',
  kind: 'users',
  users: [
    {
      name: '가나다라마바',
      level: 5,
      class: 2,
      invisible: false,
      room: { roomId: 7, name: '광장' },
      idleSeconds: 0,
      disconnected: false,
    },
    MERLIN,
    { ...MERLIN, name: '홍길동', level: 12, class: 4, invisible: false, room: null },
    { ...MERLIN, name: '나그네', level: 30, class: 4, disconnected: false, idleSeconds: 59 },
  ],
}
/** 화면에서 보이는 줄. 한 사람이 세 줄이고, 이 값들은 아래 세 폭에서 더 나뉘지 않는다. */
const USER_LINES = [
  '레벨  직업  사용자',
  '------------------',
  '[  5] 권법  가나다라마바',
  '  방 7: 광장',
  '  쉰 시간 00:00',
  '[100] 운영 *Merlin',
  '  방 12345: 대장간 뒷골목',
  '  쉰 시간 121:05 끊김',
  '[ 12] 검사  홍길동',
  '  방 (알 수 없음)',
  '  쉰 시간 121:05 끊김',
  '[ 30] 검사 *나그네',
  '  방 12345: 대장간 뒷골목',
  '  쉰 시간 00:59',
]

// 와이어가 받는 가장 긴 공지와 이름이고, 띄어쓰기가 없어 낱말 사이에서 줄을 바꿀 수 없다.
const NOTICES = ['가', 'W'].map((letter) => letter.repeat(CHAT_TEXT_MAX))
const LONG_NAMES = ['나', 'W'].map((letter) => letter.repeat(CHARACTER_NAME_MAX))
const LONG_ROOM = '다'.repeat(40)
const LONG_EVENTS: readonly ServerEvent[] = [
  ...NOTICES.map((text) => ({
    type: 'chat:notice' as const,
    notice: { kind: 'announcement' as const, text },
  })),
  {
    ...ADMIN_USERS,
    users: LONG_NAMES.map((name) => ({
      ...MERLIN,
      name,
      room: { roomId: 12345, name: LONG_ROOM },
    })),
  },
]

const gameLog = (page: Page) => page.getByRole('log', { name: '기록' })
const sentence = (page: Page, type: ServerEvent['type']) =>
  gameLog(page).locator(`[data-event-type="${type}"] code`)
const usersTable = (page: Page) => sentence(page, 'admin:result')

async function open(
  page: Page,
  events: readonly ServerEvent[],
  viewport: Readonly<{ width: number; height: number }> = DESKTOP,
) {
  await page.setViewportSize(viewport)
  const entered: ServerEvent = { type: 'session:entered', characterId: 'c1' }
  const { frames } = await serveGame(page, [entered, roomEvent(makeRoom()), ...events])
  await page.goto('/')
  await expect(gameLog(page).getByText('무한의 광장')).toBeVisible()
  if (events.length > 0) await expect(usersTable(page)).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  return { frames }
}

/** 글이 화면에서 나뉜 줄. 글에 든 줄바꿈과 폭이 모자라 바뀐 줄을 가리지 않는다. */
function screenLinesOf(text: Locator): Promise<string[]> {
  return text.evaluate((el) => {
    const node = el.firstChild
    if (node === null) return []
    const lines = new Map<number, string>()
    for (const [index, letter] of [...(node.textContent ?? '')].entries()) {
      if (letter === '\n') continue
      const range = document.createRange()
      range.setStart(node, index)
      range.setEnd(node, index + 1)
      const top = Math.round(range.getBoundingClientRect().top)
      lines.set(top, (lines.get(top) ?? '') + letter)
    }
    return [...lines.values()]
  })
}

async function expectNothingCut(page: Page) {
  for (const box of [gameLog(page), page.locator('html')]) {
    expect.soft(await box.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
  }
  expect.soft(await brokenText(gameLog(page))).toEqual([])
}

for (const viewport of VIEWPORTS) {
  test(`${viewport.width}px: 접속자마다 이름, 방, 쉰 시간이 제 줄에 나뉘지 않고 보인다`, async ({
    page,
  }) => {
    await open(page, [ADMIN_USERS], viewport)

    expect(await screenLinesOf(usersTable(page))).toEqual(USER_LINES)
    await expectNothingCut(page)
  })

  test(`${viewport.width}px: 긴 공지와 긴 이름이 잘리거나 가로로 넘치지 않는다`, async ({
    page,
  }) => {
    await open(page, LONG_EVENTS, viewport)

    await expect(sentence(page, 'chat:notice')).toHaveText(NOTICES.map((text) => `### ${text}`))
    for (const text of [...LONG_NAMES, LONG_ROOM]) {
      await expect(usersTable(page)).toContainText(text)
    }
    await expectNothingCut(page)
  })
}

test('입력줄에 친 `안녕 *방송`이 관리 명령으로 나간다', async ({ page }) => {
  const { frames } = await open(page, [])
  const input = page.getByRole('textbox', { name: '명령' })

  await input.fill('안녕 *방송')
  await input.press('Enter')

  await expect
    .poll(() => frames)
    .toContainEqual({
      type: 'admin:run',
      line: '안녕 *방송',
      action: { kind: 'broadcast', text: '안녕' },
    })
})
