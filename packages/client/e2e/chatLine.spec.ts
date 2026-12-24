import { expect, test, type Locator, type Page } from '@playwright/test'
import { PROTOCOL_VERSION, type ServerEvent } from 'shared/protocol'

import { inventorySnapshotEvent } from '../src/test/inventoryFixtures.testutil'
import { makeRoom, roomEvent } from '../src/test/roomFixtures.testutil'
import { makeStats, statsEvent } from '../src/test/statsFixtures.testutil'

// 대화 줄의 모양 e2e — 줄이 어디서 바뀌고 어디서 시작하는지는 jsdom이 모른다. logTables.spec.ts처럼 게임 소켓을 가짜
// 서버로 바꿔 compose 스택과 dev 로그인이 없어도 된다.

const PHONE = { width: 390, height: 844 }

/** 재는 값의 소수점 오차. */
const TOLERANCE_PX = 1

function said(text: string): ServerEvent {
  return {
    type: 'chat:said',
    channel: 'say',
    speakerCharacterId: 'c2',
    speakerName: '가람',
    text,
  }
}

/** 게임에 들어가 대화 한 줄을 받은 화면을 열고, 그 줄의 문장을 돌려준다. */
async function openChatLine(page: Page, text: string): Promise<Locator> {
  const events: readonly ServerEvent[] = [
    { type: 'system:hello', protocolVersion: PROTOCOL_VERSION },
    { type: 'session:entered', characterId: 'c1' },
    roomEvent(makeRoom()),
    statsEvent(makeStats()),
    inventorySnapshotEvent('entry', []),
    said(text),
  ]
  await page.routeWebSocket('**/game', (socket) => {
    for (const event of events) socket.send(JSON.stringify(event))
  })
  await page.setViewportSize(PHONE)
  await page.goto('/')
  const sentence = gameLog(page).locator('[data-event-type="chat:said"] code')
  await expect(sentence).toHaveText(`가람: ${text}`, { useInnerText: false })
  await page.evaluate(() => document.fonts.ready)
  return sentence
}

const gameLog = (page: Page) => page.getByRole('log', { name: '기록' })

interface Line {
  /** 공백을 뺀 글자. */
  readonly text: string
  readonly left: number
  readonly right: number
}

/** 화면에 보이는 줄마다 글자와 양 끝. 공백은 자리만 차지하고 보이지 않으므로 재지 않는다. */
function linesOf(sentence: Locator): Promise<Line[]> {
  return sentence.evaluate((root) => {
    const lines: { text: string; left: number; right: number; bottom: number }[] = []
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      const data = node.textContent ?? ''
      for (let i = 0; i < data.length; i += 1) {
        const char = data.charAt(i)
        if (char.trim() === '') continue
        const range = document.createRange()
        range.setStart(node, i)
        range.setEnd(node, i + 1)
        const rect = range.getBoundingClientRect()
        const line = lines.at(-1)
        if (line === undefined || rect.top >= line.bottom) {
          lines.push({ text: char, left: rect.left, right: rect.right, bottom: rect.bottom })
        } else {
          line.text += char
          line.right = Math.max(line.right, rect.right)
        }
      }
    }
    return lines.map(({ text, left, right }) => ({ text, left, right }))
  })
}

/** 문장이 놓인 칸의 양 끝과 글자 크기. */
function boxOf(sentence: Locator) {
  return sentence.evaluate((el) => {
    const { left, right } = el.getBoundingClientRect()
    return { left, right, fontSize: parseFloat(getComputedStyle(el).fontSize) }
  })
}

async function expectNoOverflow(page: Page, sentence: Locator): Promise<void> {
  for (const element of [sentence, gameLog(page), page.locator('html')]) {
    expect(await element.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0)
  }
  const { right } = await boxOf(sentence)
  for (const line of await linesOf(sentence)) {
    expect(line.right).toBeLessThanOrEqual(right + TOLERANCE_PX)
  }
}

test('좁은 화면: 넓은 공백으로 줄을 바꿔도 이어진 줄은 들어가 있어 새 대화로 보이지 않는다', async ({
  page,
}) => {
  // 첫 줄의 남은 자리를 넓은 공백으로 채워 다른 사람의 대화 같은 글을 다음 줄로 넘긴다.
  const sentence = await openChatLine(page, `안녕${'\u3000'.repeat(11)}나래: 안녕`)

  const lines = await linesOf(sentence)
  const { left, fontSize } = await boxOf(sentence)
  expect(lines.map(({ text }) => text)).toEqual(['가람:안녕', '나래:안녕'])
  const [first, second] = lines.map((line) => line.left - left)
  expect(Math.abs(first ?? NaN)).toBeLessThanOrEqual(TOLERANCE_PX)
  expect(Math.abs((second ?? NaN) - (first ?? NaN) - fontSize * 2)).toBeLessThanOrEqual(
    TOLERANCE_PX,
  )
  await expectNoOverflow(page, sentence)
})

for (const [name, char] of [
  ['한글', '가'],
  ['로마자', 'W'],
] as const) {
  test(`좁은 화면: 공백 없는 긴 ${name} 대화가 가로로 넘치지 않는다`, async ({ page }) => {
    const sentence = await openChatLine(page, char.repeat(120))

    await expectNoOverflow(page, sentence)
    expect((await linesOf(sentence)).length).toBeGreaterThan(2)
  })
}
