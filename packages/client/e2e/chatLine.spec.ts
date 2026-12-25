import { expect, test, type Locator, type Page } from '@playwright/test'
import type { ServerEvent } from 'shared/protocol'

import { inventorySnapshotEvent } from '../src/test/inventoryFixtures.testutil'
import { makeRoom, roomEvent } from '../src/test/roomFixtures.testutil'
import { makeStats, statsEvent } from '../src/test/statsFixtures.testutil'
import { serveGame } from './fakeGameServer'

// 로그 문장의 모양 e2e — 줄이 어디서 바뀌고 어디서 시작하는지는 jsdom이 모른다. logTables.spec.ts처럼 게임 소켓을 가짜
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

/** 게임에 들어가 events를 받은 휴대폰 화면을 연다. */
async function openGame(page: Page, ...events: readonly ServerEvent[]): Promise<void> {
  await serveGame(page, [
    { type: 'session:entered', characterId: 'c1' },
    roomEvent(makeRoom()),
    statsEvent(makeStats()),
    inventorySnapshotEvent('entry', []),
    ...events,
  ])
  await page.setViewportSize(PHONE)
  await page.goto('/')
}

/** 문장이 보이고 그 글꼴까지 내려받기를 기다린다. 글꼴은 쓰는 글자가 그려질 때 내려받기 시작한다. */
async function waitForSentence(sentence: Locator): Promise<void> {
  await expect(sentence).toBeVisible()
  await sentence.page().evaluate(() => document.fonts.ready)
}

/** event를 받은 화면을 열고, 그 줄의 문장을 돌려준다. */
async function openSentence(page: Page, event: ServerEvent): Promise<Locator> {
  await openGame(page, event)
  const sentence = gameLog(page).locator(`[data-event-type="${event.type}"] code`)
  await waitForSentence(sentence)
  return sentence
}

/** 게임에 들어가 대화 한 줄을 받은 화면을 열고, 그 줄의 문장을 돌려준다. */
async function openChatLine(page: Page, text: string): Promise<Locator> {
  const sentence = await openSentence(page, said(text))
  await expect(sentence).toHaveText(`가람: ${text}`, { useInnerText: false })
  return sentence
}

const gameLog = (page: Page) => page.getByRole('log', { name: '기록' })
const commandInput = (page: Page) => page.getByRole('textbox', { name: '명령' })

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

/** 문장이 texts의 두 줄로 보이고, 둘째 줄이 첫 줄보다 2em 안쪽에서 시작한다. */
async function expectSecondLineIndented(
  page: Page,
  sentence: Locator,
  texts: readonly [string, string],
): Promise<void> {
  const lines = await linesOf(sentence)
  const { left, fontSize } = await boxOf(sentence)
  expect(lines.map(({ text }) => text)).toEqual(texts)
  const [first, second] = lines.map((line) => line.left - left)
  expect(Math.abs(first ?? NaN)).toBeLessThanOrEqual(TOLERANCE_PX)
  expect(Math.abs((second ?? NaN) - (first ?? NaN) - fontSize * 2)).toBeLessThanOrEqual(
    TOLERANCE_PX,
  )
  await expectNoOverflow(page, sentence)
}

/** 첫 줄의 남은 자리를 넓은 공백으로 채워 다른 사람의 대화 같은 글을 다음 줄로 넘긴다. */
const spoof = (gap: number) => `안녕${'\u3000'.repeat(gap)}나래: 안녕`

test('좁은 화면: 넓은 공백으로 줄을 바꿔도 이어진 줄은 들어가 있어 새 대화로 보이지 않는다', async ({
  page,
}) => {
  const sentence = await openChatLine(page, spoof(11))

  await expectSecondLineIndented(page, sentence, ['가람:안녕', '나래:안녕'])
})

// 앞머리의 길이가 달라 첫 줄을 채우는 넓은 공백의 수도 다르다.
const SPOKEN: readonly { event: ServerEvent; lines: readonly [string, string] }[] = [
  {
    event: { type: 'chat:told', speakerName: '가람', text: spoof(5) },
    lines: ['가람이당신에게"안녕', '나래:안녕"라고이야기합니다.'],
  },
  {
    event: { type: 'chat:tellSent', targetName: '가람', text: spoof(5) },
    lines: ['당신은가람에게"안녕', '나래:안녕"라고이야기합니다.'],
  },
  {
    event: { type: 'chat:yellEchoed', text: spoof(9) },
    lines: ['누군가가"안녕', '나래:안녕!"라고외쳤습니다.'],
  },
  {
    event: { type: 'group:said', speakerCharacterId: 'c2', speakerName: '가람', text: spoof(3) },
    lines: ['가람님이그룹원들에게"안녕', '나래:안녕"라고말합니다.'],
  },
  {
    event: { type: 'family:said', speakerCharacterId: 'c2', speakerName: '가람', text: spoof(11) },
    lines: ['가람>>>안녕', '나래:안녕'],
  },
  {
    event: { type: 'marriage:said', direction: 'received', name: '가람', text: spoof(4) },
    lines: ['가람님이당신에게"안녕', '나래:안녕"라고이야기합니다.'],
  },
]

for (const { event, lines } of SPOKEN) {
  test(`좁은 화면: ${event.type}의 이어진 줄도 들어가 있다`, async ({ page }) => {
    const sentence = await openSentence(page, event)

    await expectSecondLineIndented(page, sentence, lines)
  })
}

test('좁은 화면: 줄이 바뀐 내 명령도 이어진 줄이 들어가 있다', async ({ page }) => {
  await openGame(page)
  // 13개면 첫 줄을 2px만 넘쳐, 글꼴의 폭이 조금만 달라도 줄이 바뀌지 않는다.
  await commandInput(page).fill(spoof(14))
  await commandInput(page).press('Enter')
  const sentence = gameLog(page).locator('[data-command] code')
  await waitForSentence(sentence)

  await expectSecondLineIndented(page, sentence, ['안녕', '나래:안녕'])
})

test('좁은 화면: 여러 줄 문장은 모든 줄이 같은 자리에서 시작한다', async ({ page }) => {
  const items = Array.from({ length: 12 }, (_, i) => `물건${i + 1}`)
  const sentence = await openSentence(page, { type: 'bank:list', hasAccount: true, items })

  const lines = await linesOf(sentence)
  const { left } = await boxOf(sentence)
  // 문장의 줄바꿈으로 나뉜 줄과 폭이 모자라 넘어간 줄이 함께 있다.
  expect(lines.length).toBeGreaterThan(2)
  for (const line of lines) {
    expect(Math.abs(line.left - left)).toBeLessThanOrEqual(TOLERANCE_PX)
  }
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
