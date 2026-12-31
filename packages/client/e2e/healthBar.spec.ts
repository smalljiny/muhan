import { expect, test, type Locator, type Page } from '@playwright/test'
import type { HealthBar, ServerEvent } from 'shared/protocol'

import { TEXT_SIZES, type TextSize } from '../src/components/textSizeStorage'
import { inventorySnapshotEvent } from '../src/test/inventoryFixtures.testutil'
import { makeRoom, roomEvent } from '../src/test/roomFixtures.testutil'
import { makeStats, statsEvent } from '../src/test/statsFixtures.testutil'
import { serveGame } from './fakeGameServer'
import { DESKTOP, rectOf, saveTextSize } from './screenFit'

// 대상의 체력 막대 e2e — 막대가 쪼개지는지, 공백이 접히는지, 로그가 옆으로 넘치는지는 jsdom이 모른다. chatLine.spec.ts처럼
// 게임 소켓을 가짜 서버로 바꿔 compose 스택과 dev 로그인이 없어도 된다.

const NARROW_PHONE = { width: 320, height: 640 }

/** 재는 값의 소수점 오차. */
const TOLERANCE_PX = 1

function attacked(targetName: string, targetHealth: HealthBar, died = false): ServerEvent {
  return {
    type: 'combat:attacked',
    targetInstanceId: 'm1',
    targetName,
    hit: true,
    damage: 5,
    critical: false,
    fumble: false,
    died,
    attacks: [],
    targetHealth,
  }
}

const HALF: HealthBar = { cells: 8, tier: 'yellow' }
const EMPTY: HealthBar = { cells: 0, tier: 'red' }
const FULL: HealthBar = { cells: 15, tier: 'cyan' }

const LONG_LINE = attacked('검은 갑옷을 입은 떠돌이 무사', HALF)
const LINES: readonly (readonly [string, ServerEvent])[] = [
  ['짧은 줄', attacked('생쥐', HALF)],
  ['긴 줄', LONG_LINE],
  ['처치 줄', attacked('생쥐', EMPTY, true)],
  [
    '공격 주문 줄',
    {
      type: 'magic:cast',
      outcome: 'hit',
      spellName: '화염폭풍',
      targetName: '검은 갑옷을 입은 떠돌이 무사',
      damage: 1234,
      killed: true,
      targetHealth: EMPTY,
    },
  ],
]

const gameLog = (page: Page) => page.getByRole('log', { name: '기록' })
const barOf = (sentence: Locator) => sentence.getByRole('img', { name: /^남은 체력/ })

/** 게임에 들어가 공격 결과를 받은 화면을 열고, 막대와 글꼴이 그려진 뒤 그 문장들을 돌려준다. */
async function openSentences(
  page: Page,
  size: TextSize,
  viewport: { width: number; height: number },
  ...events: readonly ServerEvent[]
): Promise<Locator> {
  await serveGame(page, [
    { type: 'session:entered', characterId: 'c1' },
    roomEvent(makeRoom()),
    statsEvent(makeStats()),
    inventorySnapshotEvent('entry', []),
    ...events,
  ])
  await saveTextSize(page, size)
  await page.setViewportSize(viewport)
  await page.goto('/')
  const sentences = gameLog(page)
    .locator('code')
    .filter({ has: page.getByRole('img') })
  await expect(sentences).toHaveCount(events.length)
  await page.evaluate(() => document.fonts.ready)
  return sentences
}

interface Letter {
  readonly char: string
  readonly inBar: boolean
  readonly top: number
  readonly bottom: number
  readonly left: number
  readonly right: number
}

/** 문장의 글자마다 막대의 글자인지와 네 끝. 막대의 공백도 잰다. */
function lettersOf(sentence: Locator): Promise<Letter[]> {
  return sentence.evaluate((root) => {
    const letters: Letter[] = []
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      const inBar = node.parentElement?.closest('[role="img"]') != null
      const data = node.textContent ?? ''
      for (let i = 0; i < data.length; i += 1) {
        const range = document.createRange()
        range.setStart(node, i)
        range.setEnd(node, i + 1)
        const { top, bottom, left, right } = range.getBoundingClientRect()
        letters.push({ char: data.charAt(i), inBar, top, bottom, left, right })
      }
    }
    return letters
  })
}

/** 막대의 17글자가 모두 한 줄에 있다. */
async function expectBarOnOneLine(sentence: Locator): Promise<void> {
  const tops = (await lettersOf(sentence)).filter(({ inBar }) => inBar).map(({ top }) => top)
  expect(tops).toHaveLength(17)
  expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(TOLERANCE_PX)
}

/** 문장, 로그, 문서가 가로로 넘치지 않고 막대가 문장 칸 안에 있다. */
async function expectNoOverflow(page: Page, sentence: Locator): Promise<void> {
  for (const element of [sentence, gameLog(page), page.locator('html')]) {
    expect(await element.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0)
  }
  // 막대의 상자가 아니라 글자를 잰다. 들여쓰기를 물려받으면 글자가 상자 밖으로 나간다.
  const box = await rectOf(sentence)
  const bar = (await lettersOf(sentence)).filter(({ inBar }) => inBar)
  expect(Math.min(...bar.map(({ left }) => left))).toBeGreaterThanOrEqual(box.x - TOLERANCE_PX)
  expect(Math.max(...bar.map(({ right }) => right))).toBeLessThanOrEqual(
    box.x + box.width + TOLERANCE_PX,
  )
}

/** 막대가 문장의 마지막 줄보다 몇 px 아래에서 시작하는지. 같은 줄이면 음수다. */
async function barDropOf(sentence: Locator): Promise<number> {
  const letters = (await lettersOf(sentence)).filter(({ char }) => char.trim() !== '')
  const words = letters.filter(({ inBar }) => !inBar)
  const bar = letters.filter(({ inBar }) => inBar)
  return Math.min(...bar.map(({ top }) => top)) - Math.max(...words.map(({ bottom }) => bottom))
}

for (const { id, label } of TEXT_SIZES) {
  for (const [name, event] of LINES) {
    test(`폭 320px, ${label}: ${name}의 막대가 쪼개지지 않고 옆으로 넘치지 않는다`, async ({
      page,
    }) => {
      const sentence = await openSentences(page, id, NARROW_PHONE, event)

      await expectBarOnOneLine(sentence)
      await expectNoOverflow(page, sentence)
    })
  }

  test(`폭 320px, ${label}: 문장 뒤에 들지 않는 막대는 통째로 다음 줄로 간다`, async ({ page }) => {
    const sentence = await openSentences(page, id, NARROW_PHONE, LONG_LINE)

    expect(await barDropOf(sentence)).toBeGreaterThanOrEqual(0)
  })

  test(`폭 320px, ${label}: 빈 막대와 가득 찬 막대의 폭이 같다`, async ({ page }) => {
    const events = [attacked('생쥐', EMPTY), attacked('생쥐', FULL)]
    const sentences = await openSentences(page, id, NARROW_PHONE, ...events)

    const empty = await rectOf(barOf(sentences.nth(0)))
    const full = await rectOf(barOf(sentences.nth(1)))
    expect(Math.abs(empty.width - full.width)).toBeLessThanOrEqual(TOLERANCE_PX)
  })
}

test('넓은 화면: 자리가 있으면 막대가 문장과 같은 줄에서 빈칸 뒤에 이어진다', async ({ page }) => {
  const sentence = await openSentences(page, 'normal', DESKTOP, attacked('생쥐', HALF))

  expect(await barDropOf(sentence)).toBeLessThan(0)
  const letters = (await lettersOf(sentence)).filter(({ char }) => char.trim() !== '')
  const wordsEnd = Math.max(...letters.filter(({ inBar }) => !inBar).map(({ right }) => right))
  const barStart = Math.min(...letters.filter(({ inBar }) => inBar).map(({ left }) => left))
  expect(barStart).toBeGreaterThan(wordsEnd)
})
