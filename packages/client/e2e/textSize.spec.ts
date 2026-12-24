import { expect, test, type Locator, type Page } from '@playwright/test'
import type { ServerEvent } from 'shared/protocol'

import { makeItemView, inventorySnapshotEvent } from '../src/test/inventoryFixtures.testutil'
import { makeRoom, roomEvent } from '../src/test/roomFixtures.testutil'
import { makeSpell, spellsEvent } from '../src/test/spellFixtures.testutil'
import { makeStats, statsEvent } from '../src/test/statsFixtures.testutil'
import { serveGame } from './fakeGameServer'

// 글자 크기 e2e — 가장 큰 글자에서 글자가 잘리거나 넘치거나 겹치는지는 jsdom이 모른다. 게임 소켓을 가짜 서버로 바꿔
// compose 스택과 dev 로그인이 없어도 된다.

const PHONE = { width: 390, height: 844 }
/** 두 패널이 함께 보이는 가장 좁은 쪽의 넓은 배치. */
const NARROW_DESKTOP = { width: 1100, height: 800 }
const VIEWPORTS = [
  ['320px', { width: 320, height: 640 }],
  ['390px', PHONE],
  ['1440px', { width: 1440, height: 900 }],
] as const
type Viewport = Readonly<{ width: number; height: number }>

const STORAGE_KEY = 'muhan:textSize:v1'
/** 단계마다 글자 변수의 값. */
const FONT_SIZES = [
  { label: '더 크게', name: '24px', title: '22px', input: '21px', body: '20px', small: '18px' },
  { label: '크게', name: '22px', title: '20px', input: '19px', body: '18px', small: '16px' },
  { label: '보통', name: '20px', title: '18px', input: '17px', body: '16px', small: '14px' },
] as const

const POSTED_AT = Date.UTC(2026, 11, 24, 0, 5)
const COUNTS = { postedAt: POSTED_AT, lineCount: 100, readnum: 12480 }
const POST = { number: 12, author: '가'.repeat(12), title: '나'.repeat(20), ...COUNTS }
const SPEAKER = { speakerCharacterId: 'c2', speakerName: '가람' }
const said = (text: string): ServerEvent => ({
  type: 'chat:said',
  channel: 'say',
  ...SPEAKER,
  text,
})
const told = (text: string): ServerEvent => ({ type: 'chat:told', speakerName: '나래', text })
const ACTOR = { actorCharacterId: 'c2', actorName: '가람' }
const ACTED: ServerEvent = { type: 'chat:acted', action: '웃어', perspective: 'observer', ...ACTOR }
const FAMILY: ServerEvent = { type: 'family:said', text: '안녕 '.repeat(20), ...SPEAKER }
const FULL = { hpCurrent: 12345, hpMax: 12345, mpCurrent: 12345, mpMax: 12345 }
const ENTRY: readonly ServerEvent[] = [
  { type: 'session:entered', characterId: 'c1' },
  roomEvent(
    makeRoom({
      name: '무한의 광장 한가운데',
      exits: ['동', '서', '남', '북', '남서', '북동', '위', '밑', '휴게실'],
      occupants: [{ characterId: 'c2', name: '제갈공명이' }],
      creatures: [{ instanceId: 'm1', name: '커다란 들쥐', level: 125 }],
    }),
  ),
  statsEvent(makeStats({ ...FULL, gold: 2_147_483_647, stats: [63, 63, 63, 63, 63] })),
  inventorySnapshotEvent('entry', [
    makeItemView({ name: '파란 물약', useVerb: 'drink' }),
    makeItemView({ id: 'item-2', name: '가죽갑옷', equipped: true, slot: 0 }),
  ]),
  spellsEvent(makeSpell({ manaCost: 100 }), makeSpell({ name: '화염구슬', group: 'attack' })),
]
const BOARD: ServerEvent = { type: 'board:listing', entries: [POST] }
const TOGGLES = { tells: true, broadcast: false, cheer: true, familyRecall: false }
/** 로그의 표와 네 글자 분류. */
const LOG: readonly ServerEvent[] = [
  { type: 'shop:list', items: [{ name: '아주 긴 창', price: 1_234_567_890 }] },
  BOARD,
  { type: 'board:article', ...POST, lines: ['다'.repeat(127), '짧은 줄'] },
  { type: 'character:options', wimpy: 1_234_567_890, ...TOGGLES },
  { type: 'mail:letters', letters: [{ sender: '나래', sentAt: POSTED_AT, lines: ['안녕'] }] },
  ACTED,
  FAMILY,
]
/** 가장 큰 화면에서도 로그가 넘친다. */
const PAST = Array.from({ length: 80 }, (_, index) => said(`지난 말 ${index}번`))

const gameLog = (page: Page) => page.getByRole('log', { name: '기록' })
const tabs = (page: Page) => page.getByRole('group', { name: '보기' })
const newLines = (page: Page) => page.getByRole('button', { name: /맨 아래로$/ })
const button = (scope: Page | Locator, name: string) =>
  scope.getByRole('button', { name, exact: true })

/** 저장된 크기로 연 첫 화면. */
async function open(page: Page, viewport: Viewport, size = 'larger'): Promise<void> {
  const stored: [string, string] = [STORAGE_KEY, size]
  await page.addInitScript(([key, value]) => localStorage.setItem(key, value), stored)
  await page.setViewportSize(viewport)
  await page.goto('/')
}

/** 저장된 크기로 게임에 들어간 화면. */
async function enter(
  page: Page,
  viewport: Viewport,
  events: readonly ServerEvent[] = [],
  size?: string,
) {
  const { send } = await serveGame(page, [...ENTRY, ...events])
  await open(page, viewport, size)
  await expect(gameLog(page)).toBeVisible()
  await expect(button(page, '도망')).toBeEnabled()
  await page.evaluate(() => document.fonts.ready)
  return { send }
}

/**
 * root 안에서 글자가 제 칸이나 화면 밖으로 나가거나, 다른 글자와 겹치거나, 칸이 가로로 넘친 곳. 스크롤 칸은 세로로
 * 넘치는 것만 정상이다. 옆으로 스크롤하는 추천 줄과 출구 줄, 말줄임하는 방 이름은 가로로 넘쳐도 정상이다.
 */
async function brokenText(root: Locator): Promise<string[]> {
  await root.page().evaluate(() => document.fonts.ready)
  return root.evaluate((rootElement) => {
    const SLACK = 1
    const problems = new Set<string>()
    const pieces: { node: Node; text: string; l: number; t: number; r: number; b: number }[] = []
    const isShown = (el: Element) =>
      el.checkVisibility({ visibilityProperty: true }) && el.closest('.visually-hidden') === null
    const goesSideways = (el: Element, { overflowX, textOverflow }: CSSStyleDeclaration) =>
      textOverflow === 'ellipsis' ||
      (overflowX === 'auto' && el.matches('[aria-label="이어 쓸 말"], [aria-label="출구"]'))

    /** 글자 하나를 조상의 칸과 견주고, 스크롤 칸에 가리지 않은 부분을 모은다. */
    const check = (node: Node, text: string, rect: DOMRect) => {
      let { left: l, top: t, right: r, bottom: b } = rect
      let [checksX, checksY] = [true, true]
      for (let el = node.parentElement; el !== null; el = el.parentElement) {
        const style = getComputedStyle(el)
        if (style.display === 'inline') continue
        const box = el.getBoundingClientRect()
        checksX &&= !goesSideways(el, style)
        checksY &&= style.overflowY !== 'auto'
        const outX = rect.left < box.left - SLACK || rect.right > box.right + SLACK
        const outY = rect.top < box.top - SLACK || rect.bottom > box.bottom + SLACK
        if (checksX && outX) problems.add(`가로로 나감: ${text}`)
        if (checksY && outY) problems.add(`세로로 나감: ${text}`)
        if (style.overflowX !== 'visible') {
          ;[l, t] = [Math.max(l, box.left), Math.max(t, box.top)]
          ;[r, b] = [Math.min(r, box.right), Math.min(b, box.bottom)]
        }
        if (style.position === 'fixed') break
      }
      if (r <= l || b <= t) return
      const last = pieces.at(-1)
      if (last?.node === node && last.t === t && last.b === b) last.r = r
      else pieces.push({ node, text, l, t, r, b })
    }

    const walker = document.createTreeWalker(rootElement, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      const data = node.textContent ?? ''
      if (node.parentElement === null || !isShown(node.parentElement)) continue
      for (let index = 0; index < data.length; index += 1) {
        if (data.charAt(index).trim() === '') continue
        const range = document.createRange()
        range.setStart(node, index)
        range.setEnd(node, index + 1)
        check(node, data.trim().slice(0, 20), range.getBoundingClientRect())
      }
    }
    pieces.forEach((a, index) => {
      for (const other of pieces.slice(index + 1)) {
        const width = Math.min(a.r, other.r) - Math.max(a.l, other.l)
        const height = Math.min(a.b, other.b) - Math.max(a.t, other.t)
        if (a.node === other.node || width <= SLACK || height <= SLACK) continue
        problems.add(`겹침: ${a.text} / ${other.text}`)
      }
    })

    for (const el of [document.documentElement, ...rootElement.querySelectorAll('*')]) {
      if (!isShown(el)) continue
      const style = getComputedStyle(el)
      if (el.matches('input:not([type]), textarea')) {
        const { paddingTop, paddingBottom, lineHeight } = style
        const room = el.clientHeight - parseFloat(paddingTop) - parseFloat(paddingBottom)
        if (room < parseFloat(lineHeight) - SLACK) problems.add(`한 줄보다 낮음: ${el.tagName}`)
      } else if (
        el.scrollWidth > el.clientWidth &&
        (el === document.documentElement || style.overflowX !== 'visible') &&
        !goesSideways(el, style)
      ) {
        problems.add(`칸이 가로로 넘침: ${el.tagName} ${el.className}`)
      }
    }
    return [...problems]
  })
}

/** 글자가 놓인 양 끝과 줄 수. */
function lettersOf(locator: Locator) {
  return locator.evaluate((el) => {
    const range = document.createRange()
    range.selectNodeContents(el.firstChild ?? el)
    const { left, right } = range.getBoundingClientRect()
    const tops = [...range.getClientRects()].map(({ top }) => Math.round(top))
    return { left, right, lines: new Set(tops).size }
  })
}

async function rectOf(locator: Locator) {
  const rect = await locator.boundingBox()
  if (rect === null) throw new Error('보이지 않는 요소다')
  return { ...rect, right: rect.x + rect.width, bottom: rect.y + rect.height }
}

test('고른 크기마다 글자 변수가 정한 값이고 화면의 글자가 바로 바뀐다', async ({ page }) => {
  await enter(page, PHONE, [], 'normal')
  await page.getByText('추가 입력').click()

  for (const { label, ...sizes } of FONT_SIZES) {
    await page.getByRole('radio', { name: label, exact: true }).check()
    const values = await page.evaluate((names) => {
      const style = getComputedStyle(document.documentElement)
      return names.map((name) => [name, style.getPropertyValue(`--font-size-${name}`)] as const)
    }, Object.keys(sizes))
    expect(Object.fromEntries(values)).toEqual(sizes)
    await expect(button(page, '도망')).toHaveCSS('font-size', sizes.body)
    await expect(page.getByRole('textbox', { name: '명령' })).toHaveCSS('font-size', sizes.input)
  }
})

for (const [name, viewport] of VIEWPORTS) {
  test.describe(`폭 ${name}, 더 크게`, () => {
    test('머리글, 탭 줄, 로그의 표, 추천 버튼의 글자가 잘리지 않는다', async ({ page }) => {
      await enter(page, viewport, LOG)
      await expect(gameLog(page).getByRole('region')).toHaveCount(5)
      expect(await brokenText(page.locator('body'))).toEqual([])
      // 추천 줄과 출구 줄의 버튼은 세로로 넘치지 않는다.
      const rows = page.locator('[aria-label="이어 쓸 말"], main ul[aria-label="출구"]')
      const extra = await rows.evaluateAll((all) =>
        all.map((it) => it.scrollHeight - it.clientHeight),
      )
      expect(extra).toEqual(viewport.width <= 1080 ? [0, 0] : [0])

      await page.getByRole('textbox', { name: '명령' }).fill('제갈공명이 안녕하세요')
      await expect(button(page, '제갈공명이에게 이야기')).toBeVisible()
      expect(await brokenText(page.locator('body'))).toEqual([])
    })

    test('방 패널과 나 패널의 글자가 잘리지 않는다', async ({ page }) => {
      await enter(page, viewport)
      for (const [opener, content] of [
        ['방', '방'],
        ['나 · 소지품', '스탯'],
      ] as const) {
        if (viewport.width <= 1080) await button(page, opener).click()
        const panel = page.locator(`div:has(> section[aria-label="${content}"])`)
        await expect(panel).toBeVisible()
        expect(await brokenText(panel)).toEqual([])
        // 좁은 화면에서는 연 패널이 여는 버튼을 가린다.
        if (viewport.width <= 1080 && content === '방') await button(panel, '닫기').click()
      }
    })

    test('글쓰기 칸의 글자가 잘리지 않는다', async ({ page }) => {
      const { send } = await enter(page, viewport)
      const title = page.getByRole('textbox', { name: '제목' })
      send({ type: 'mail:composing', recipient: '제갈공명이' })
      await expect(page.getByRole('textbox', { name: '내용' })).toBeVisible()
      await expect(title).toHaveCount(0)
      expect(await brokenText(page.locator('body'))).toEqual([])

      send({ type: 'board:composing' })
      await expect(title).toBeVisible()
      expect(await brokenText(page.locator('body'))).toEqual([])
      // 안내가 버튼 옆의 좁은 자리에 갇혀 글 칸을 밀어내지 않고, 두 버튼은 한 줄에 있다.
      const note = page.getByText(/^새 줄에 마침표/)
      expect((await lettersOf(note)).lines).toBeLessThanOrEqual(3)
      const [cancel, post] = [button(page, '그만두기'), button(page, '올리기')]
      expect((await rectOf(cancel)).y).toBe((await rectOf(post)).y)
    })

    test('오류 배너, 주문 서랍, 추가 입력의 글자가 잘리지 않는다', async ({ page }) => {
      const { send } = await enter(page, viewport)
      const banner = page.getByRole('alert')
      for (const [code, guidance] of [
        ['rule_rejected', '오류가 발생했습니다.'],
        ['session_state', '세션 상태가 올바르지 않습니다.'],
      ] as const) {
        send({ type: 'error', code, message: '우편함이 가득 찼습니다.' })
        await expect(banner).toContainText(guidance)
        expect(await brokenText(banner)).toEqual([])
        expect((await lettersOf(button(banner, '닫기'))).lines).toBe(1)
      }
      await button(banner, '닫기').click()

      await button(page, '주문').click()
      await expect(page.getByRole('group', { name: '주문 고르기' })).toBeVisible()
      expect(await brokenText(page.locator('body'))).toEqual([])
      await button(page, '주문').click()

      await page.getByText('추가 입력').click()
      expect(await brokenText(page.locator('body'))).toEqual([])
    })

    test('접속 화면과 끊긴 화면의 글자가 잘리지 않는다', async ({ page }) => {
      const hero = { characterId: 'c1', name: '제갈공명이', class: 1, race: 1, level: 127 }
      const { send } = await serveGame(page, [
        { type: 'session:characterList', characters: [hero] },
        { type: 'session:prompt', promptId: 'session:select-character', kind: 'selectCharacter' },
      ])
      await open(page, viewport)
      await expect(page.getByText(hero.name)).toBeVisible()
      expect(await brokenText(page.locator('body'))).toEqual([])

      send({ type: 'session:prompt', promptId: 'create:alignment', kind: 'createField' })
      await expect(page.getByText(/성향을 고르십시요/)).toBeVisible()
      expect(await brokenText(page.locator('body'))).toEqual([])

      await page.routeWebSocket('**/game', (socket) => socket.close())
      await page.reload()
      await expect(button(page, '재연결')).toBeVisible()
      expect(await brokenText(page.locator('body'))).toEqual([])
    })

    test('네 글자 분류가 한 줄로 칸 안에 들고 문장과 겹치지 않는다', async ({ page }) => {
      await enter(page, viewport, [ACTED, FAMILY])
      for (const [type, text] of [
        ['chat:acted', '감정표현'],
        ['family:said', '패거리말'],
      ] as const) {
        const row = gameLog(page).locator(`[data-event-type="${type}"]`)
        const label = row.locator('> span')
        await expect(label).toHaveText(text)
        const letters = await lettersOf(label)
        expect(letters.lines).toBe(1)
        expect(letters.right).toBeLessThanOrEqual((await rectOf(label)).right + 0.5)
        expect(letters.right).toBeLessThanOrEqual((await lettersOf(row.locator('code'))).left + 0.5)
      }
    })

    test('탭, 안 본 이야기의 점, `99+` 새 글 버튼이 겹치지 않는다', async ({ page }) => {
      const { send } = await enter(page, viewport, PAST)
      await expect(gameLog(page).getByText('지난 말 79번')).toBeInViewport({ ratio: 1 })
      const barHeight = async () => (await rectOf(tabs(page).locator('..'))).height
      const before = await barHeight()
      await gameLog(page).evaluate((el) => {
        el.scrollTop -= 300
      })
      await expect
        .poll(async () => {
          send(told('이야기'))
          return newLines(page).count()
        })
        .toBe(1)
      for (let index = 0; index < 100; index += 1) send(told(`이야기 ${index}번`))
      await expect(newLines(page)).toHaveText('새 글 99+ · 맨 아래로')

      expect(await brokenText(page.locator('body'))).toEqual([])
      const more = await rectOf(newLines(page))
      const group = await rectOf(tabs(page))
      expect(more.x >= group.right || more.y >= group.bottom).toBe(true)
      expect(more.right).toBeLessThanOrEqual(viewport.width)
      // 두 줄이 드는 폭이면 버튼이 생겨도 탭 줄이 높아지지 않는다.
      if (viewport.width >= PHONE.width) expect(await barHeight()).toBe(before)
      expect((await lettersOf(newLines(page))).lines).toBeLessThanOrEqual(2)

      const chat = tabs(page).getByRole('button', { name: /^대화/ })
      const dot = await rectOf(chat.locator('[aria-hidden="true"]'))
      const tab = await rectOf(chat)
      expect(dot.x).toBeGreaterThanOrEqual((await lettersOf(chat)).right)
      expect(dot.right).toBeLessThanOrEqual(tab.right)
      expect(dot.y).toBeGreaterThanOrEqual(tab.y)
      expect(dot.right <= more.x || dot.bottom <= more.y).toBe(true)
    })

    test('바닥을 따라가던 로그는 크기를 바꿔도 바닥에 있다', async ({ page }) => {
      await enter(page, viewport, PAST, 'normal')
      await page.getByText('추가 입력').click()
      const last = gameLog(page).getByText('지난 말 79번')
      await expect(last).toBeInViewport({ ratio: 1 })
      const before = await gameLog(page).evaluate((el) => el.scrollHeight)

      await page.getByRole('radio', { name: '더 크게', exact: true }).check()

      await expect.poll(() => gameLog(page).evaluate((el) => el.scrollHeight)).not.toBe(before)
      await expect
        .poll(() =>
          gameLog(page).evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight),
        )
        .toBeLessThanOrEqual(1)
      await expect(last).toBeInViewport({ ratio: 1 })
      await expect(newLines(page)).toHaveCount(0)
    })
  })
}

test('넓은 배치의 좁은 쪽, 더 크게: 게시판의 제목 칸에 세 글자는 든다', async ({ page }) => {
  await enter(page, NARROW_DESKTOP, [BOARD])
  const name = gameLog(page).getByRole('button', { name: /^12 / }).locator('> span').first()
  expect((await rectOf(name)).width).toBeGreaterThanOrEqual(60)
  expect(await brokenText(page.locator('body'))).toEqual([])
})

test('보통: 분류 이름의 칸은 56px 그대로다', async ({ page }) => {
  await enter(page, PHONE, [ACTED], 'normal')
  const label = gameLog(page).locator('[data-event-type="chat:acted"] > span')
  expect((await rectOf(label)).width).toBe(56)
})
