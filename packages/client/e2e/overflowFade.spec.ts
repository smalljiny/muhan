import { expect, test, type Locator, type Page } from '@playwright/test'
import type { ServerEvent } from 'shared/protocol'

import { inventorySnapshotEvent } from '../src/test/inventoryFixtures.testutil'
import { makeRoom, roomEvent } from '../src/test/roomFixtures.testutil'
import { HEAL, spellsEvent } from '../src/test/spellFixtures.testutil'
import { makeStats, statsEvent } from '../src/test/statsFixtures.testutil'
import { serveGame } from './fakeGameServer'
import { openSettings } from './screenFit'

// 넘친 버튼 줄의 흐린 끝 e2e — jsdom에는 레이아웃과 마스크, 초점이 부르는 스크롤이 없다. 넘치는 방으로 옮겨야 하므로
// 게임 소켓을 가짜 서버로 바꾼다.

const PHONE = { width: 390, height: 844 }
const FADE_PX = 24

const emptyRoom = { occupants: [], creatures: [], items: [] }
const plainRoom = makeRoom({ ...emptyRoom, exits: ['동'] })
// `휴게실`이 여섯째라야 줄의 끝에 걸친다. `지도`가 줄 끝을 차지해, 한 글자 출구가 이어지면 끝이 버튼 사이에 온다.
const crowdedRoom = makeRoom({
  ...emptyRoom,
  exits: ['동', '서', '남', '북', '위', '휴게실', '밑', '대장간', '선착장', '비밀통로'],
  creatures: ['들쥐', '늙은 해적', '무림맹 문지기'].map((name, index) => ({
    instanceId: `m${index}`,
    name,
    level: 1,
    unkillable: false,
  })),
})

const ENTRY: readonly ServerEvent[] = [
  { type: 'session:entered', characterId: 'c1' },
  roomEvent(plainRoom),
  statsEvent(makeStats()),
  inventorySnapshotEvent('entry', []),
  spellsEvent(HEAL),
]

const input = (page: Page) => page.getByRole('textbox', { name: '명령' })
const suggestionBar = (page: Page) => page.getByRole('group', { name: '이어 쓸 말' })
const exitRow = (page: Page) => page.getByRole('list', { name: '출구', exact: true })

const ROWS = [
  ['추천 줄', suggestionBar],
  ['출구 줄', exitRow],
] as const

async function openGame(page: Page) {
  const game = await serveGame(page, ENTRY)
  await page.setViewportSize(PHONE)
  await page.goto('/')
  await expect(exitRow(page).getByRole('button')).toHaveCount(1)
  await page.evaluate(() => document.fonts.ready)
  return game
}

async function rectOf(locator: Locator) {
  const rect = await locator.boundingBox()
  if (rect === null) throw new Error('보이지 않는 요소다')
  return rect
}

const maskOf = (row: Locator) => row.evaluate((it) => getComputedStyle(it).maskImage)
const hiddenWidth = (row: Locator) => row.evaluate((it) => it.scrollWidth - it.clientWidth)
const scrollTo = (row: Locator, left: number) =>
  row.evaluate((it, to) => {
    it.scrollLeft = to
  }, left)

/** 버튼이 줄 안에서 흐려지지 않은 자리에 다 들어 있는지 본다. 흐린 쪽만 흐린 폭을 뺀다. */
async function expectOutsideFade(row: Locator, button: Locator, name: string) {
  const [rowRect, rect, fade] = [
    await rectOf(row),
    await rectOf(button),
    await row.getAttribute('data-fade'),
  ]
  const start = fade === 'start' || fade === 'both' ? FADE_PX : 0
  const end = fade === 'end' || fade === 'both' ? FADE_PX : 0
  // 스크롤 자리가 화소에 맞춰지며 1px 안쪽으로 어긋난다.
  expect(rect.x, `${name}의 왼쪽`).toBeGreaterThanOrEqual(rowRect.x + start - 1)
  expect(rect.x + rect.width, `${name}의 오른쪽`).toBeLessThanOrEqual(
    rowRect.x + rowRect.width - end + 1,
  )
}

for (const [name, rowIn] of ROWS) {
  test(`${name}: 넘친 쪽만 흐리고, 끝까지 밀면 사라지며, 자리와 높이는 그대로다`, async ({
    page,
  }) => {
    const game = await openGame(page)
    const row = rowIn(page)
    const clear = `linear-gradient(to right, rgba(0, 0, 0, 0), rgb(0, 0, 0) ${FADE_PX}px`
    const START = `${clear})`
    const END = `linear-gradient(to right, rgb(0, 0, 0) calc(100% - ${FADE_PX}px), rgba(0, 0, 0, 0))`
    const BOTH = `${clear}, rgb(0, 0, 0) calc(100% - ${FADE_PX}px), rgba(0, 0, 0, 0))`

    // `봐`에는 이어 쓸 말이 없어 `도망`과 `주문`만 남는다.
    await input(page).fill('봐')
    await expect.poll(() => hiddenWidth(row)).toBe(0)
    expect(await maskOf(row)).toBe('none')
    const before = await rectOf(row)

    await input(page).fill('')
    game.send(roomEvent(crowdedRoom))
    await expect.poll(() => hiddenWidth(row)).toBeGreaterThan(2 * FADE_PX)
    await expect.poll(() => maskOf(row)).toBe(END)
    expect(await rectOf(row)).toEqual(before)

    await scrollTo(row, FADE_PX)
    await expect.poll(() => maskOf(row)).toBe(BOTH)

    await scrollTo(row, await hiddenWidth(row))
    await expect.poll(() => maskOf(row)).toBe(START)
    expect(await rectOf(row)).toEqual(before)

    await scrollTo(row, 0)
    await expect.poll(() => maskOf(row)).toBe(END)
  })

  test(`${name}: Tab과 Shift+Tab으로 옮겨 간 버튼은 흐린 자리 밖에 있다`, async ({ page }) => {
    const game = await openGame(page)
    game.send(roomEvent(crowdedRoom))
    const row = rowIn(page)
    await expect(row).toHaveAttribute('data-fade', 'end')
    const buttons = await row.getByRole('button').all()
    expect(buttons.length).toBeGreaterThan(4)

    const seen = new Set<string | null>()
    const visit = async (button: Locator) => {
      await expect(button).toBeFocused()
      // 스크롤은 다음 프레임에 이벤트로 알려진다.
      await page.evaluate(
        () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
      )
      seen.add(await row.getAttribute('data-fade'))
      await expectOutsideFade(row, button, (await button.textContent()) ?? '')
    }

    await buttons[0]?.focus()
    for (const [index, button] of buttons.entries()) {
      if (index > 0) await page.keyboard.press('Tab')
      await visit(button)
    }
    for (const button of [...buttons].reverse().slice(1)) {
      await page.keyboard.press('Shift+Tab')
      await visit(button)
    }
    // 세 자리를 모두 지나야 흐린 쪽을 잰 것이다.
    expect([...seen].sort()).toEqual(['both', 'end', 'start'])
  })
}

test('출구 줄: 글자 크기만 바꿔도 넘친 쪽을 다시 정한다', async ({ page }) => {
  const game = await openGame(page)
  // `지도`가 줄 끝을 차지한 뒤로 여섯은 `보통`에서도 넘친다. 이 다섯은 `보통`에서 다 들고 `더 크게`에서 넘친다.
  const exits = ['동', '서', '남', '북', '휴게실']
  game.send(roomEvent(makeRoom({ ...emptyRoom, exits })))
  const row = exitRow(page)
  await expect(row.getByRole('button')).toHaveCount(5)
  await openSettings(page)
  const choose = (label: string) => page.getByRole('radio', { name: label, exact: true }).check()
  expect(await hiddenWidth(row)).toBe(0)
  await expect(row).not.toHaveAttribute('data-fade')

  await choose('더 크게')
  await expect.poll(() => hiddenWidth(row)).toBeGreaterThan(1)
  await expect(row).toHaveAttribute('data-fade', 'end')

  await choose('보통')
  await expect.poll(() => hiddenWidth(row)).toBe(0)
  await expect(row).not.toHaveAttribute('data-fade')
})

test('추천 줄: 넘쳐도 처음 자리에서는 `도망`이 흐려지지 않는다', async ({ page }) => {
  const game = await openGame(page)
  game.send(roomEvent(crowdedRoom))
  const bar = suggestionBar(page)
  await expect(bar).toHaveAttribute('data-fade', 'end')

  expect(await bar.evaluate((it) => it.scrollLeft)).toBe(0)
  const flee = bar.getByRole('button', { name: '도망', exact: true })
  expect((await rectOf(flee)).x).toBe((await rectOf(bar)).x)
  await expectOutsideFade(bar, flee, '도망')
})

test('출구 줄: 끝에 걸친 버튼을 마우스로 눌러도 줄이 움직이지 않는다', async ({ page }) => {
  const game = await openGame(page)
  game.send(roomEvent(crowdedRoom))
  const row = exitRow(page)
  await expect(row).toHaveAttribute('data-fade', 'end')
  const rowRect = await rectOf(row)
  const edge = rowRect.x + rowRect.width
  const rects = await Promise.all((await row.getByRole('button').all()).map(rectOf))
  const cut = rects.find((rect) => rect.x < edge && rect.x + rect.width > edge)
  if (cut === undefined) throw new Error('끝에 걸친 버튼이 없다')

  await page.mouse.move((cut.x + edge) / 2, cut.y + cut.height / 2)
  await page.mouse.down()
  await expect(row.locator(':focus')).toHaveCount(1)

  expect(await row.evaluate((it) => it.scrollLeft)).toBe(0)
})

test('출구 줄: 버튼을 못 쓰는 동안 줄이 받은 초점의 테두리를 흐림이 자르지 않는다', async ({
  page,
}) => {
  const game = await openGame(page)
  game.send(roomEvent(crowdedRoom))
  const row = exitRow(page)
  await expect(row).toHaveAttribute('data-fade', 'end')
  await expect.poll(() => maskOf(row)).not.toBe('none')

  // 다음에 보내는 때 연결이 끊기게 한다.
  await page.evaluate(() => {
    WebSocket.prototype.send = function () {
      this.close()
    }
  })
  await row.getByRole('button').first().press('Enter')
  await expect(row.getByRole('button', { disabled: false })).toHaveCount(0)
  // 안에 초점을 받을 것이 없으면 브라우저가 스크롤 칸을 탭 순서에 넣는다.
  await page.keyboard.press('Tab')
  await expect(row).toBeFocused()

  await expect(row).toHaveAttribute('data-fade', 'end')
  expect(await maskOf(row)).toBe('none')
  expect(await row.evaluate((it) => getComputedStyle(it).outlineStyle)).toBe('solid')
})
