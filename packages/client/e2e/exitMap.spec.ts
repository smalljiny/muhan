import { expect, test, type Locator, type Page } from '@playwright/test'
import type { ServerEvent } from 'shared/protocol'

import type { TextSize } from '../src/components/textSizeStorage'
import { makeRoom, roomEvent } from '../src/test/roomFixtures.testutil'
import { serveGame } from './fakeGameServer'
import { DESKTOP, rectOf, saveTextSize } from './screenFit'

// 인접 지도의 배치 e2e — 칸의 높이와 자리, 넘침, 이동 뒤의 초점은 jsdom이 모른다. 게임 소켓을 가짜 서버로 바꾼다.

const SMALL_PHONE = { width: 320, height: 640 }

const LONG = '아주 길고도 긴 이름을 가진 바닷가 절벽 아래의 동굴'
const DIRECTIONS = ['북서', '북', '북동', '서', '동', '남서', '남', '남동'] as const
const emptyRoom = { occupants: [], creatures: [], items: [] }
const fullRoom = makeRoom({
  ...emptyRoom,
  name: LONG,
  exits: [...DIRECTIONS, '위', '밑', '휴게실', '아주길고도긴이름을가진출구의이름', '문'],
  exitPlaces: [LONG, null, '성문', '', LONG, '숲', LONG, null, LONG, null, '쉼터', LONG, null],
})
const corridor = makeRoom({ ...emptyRoom, roomId: 2, exits: ['서'], exitPlaces: ['성문'] })

const exitList = (page: Page) =>
  page.locator('section[aria-label="방"]').getByRole('list', { name: '출구' })
const exitButton = (page: Page, name: string) =>
  exitList(page).getByRole('button', { name: new RegExp(`^${name},`) })
const here = (page: Page, name: string) =>
  exitList(page).locator('[aria-hidden]', { hasText: name })

async function openGame(
  page: Page,
  viewport: Readonly<{ width: number; height: number }>,
  size: TextSize,
  room = fullRoom,
) {
  await saveTextSize(page, size)
  const entry: readonly ServerEvent[] = [
    { type: 'session:entered', characterId: 'c1' },
    roomEvent(room),
  ]
  const game = await serveGame(page, entry, ({ type }) => type === 'world:move')
  await page.setViewportSize(viewport)
  await page.goto('/')
  if (viewport.width <= 1080) await page.getByRole('button', { name: '방', exact: true }).click()
  await expect(exitList(page)).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  return game
}

test('칸 높이는 `보통`에서 56px이고 `더 크게`에서 더 높다', async ({ page }) => {
  await openGame(page, DESKTOP, 'normal')
  const heights = async () => {
    const cells = [here(page, LONG), ...DIRECTIONS.map((name) => exitButton(page, name))]
    return new Set((await Promise.all(cells.map(rectOf))).map((rect) => rect.height))
  }
  expect([...(await heights())]).toEqual([56])

  await page.getByText('추가 입력').click()
  await page.getByRole('radio', { name: '더 크게', exact: true }).check()
  const [larger, ...rest] = await heights()
  expect(rest).toEqual([])
  expect(larger).toBeGreaterThan(56)
})

for (const [label, size] of [
  ['보통', 'normal'],
  ['더 크게', 'larger'],
] as const) {
  test(`${label}: 방향대로 놓이고, 방향 한 줄과 이름 두 줄이 칸에 다 들어간다`, async ({
    page,
  }) => {
    await openGame(page, DESKTOP, size)
    // 칸의 글이 위아래로 잘리지 않는다. 두 줄을 넘는 이름만 제 상자에서 줄인다.
    const cutOf = (cell: Locator) => cell.evaluate((it) => it.scrollHeight - it.clientHeight)
    const center = await rectOf(here(page, LONG))
    expect(await cutOf(here(page, LONG)), '지금 방의 넘침').toBe(0)
    for (const [name, dx, dy] of [
      ['북서', -1, -1],
      ['북', 0, -1],
      ['북동', 1, -1],
      ['서', -1, 0],
      ['동', 1, 0],
      ['남서', -1, 1],
      ['남', 0, 1],
      ['남동', 1, 1],
    ] as const) {
      const rect = await rectOf(exitButton(page, name))
      expect(Math.sign(Math.round(rect.x - center.x)), `${name}의 가로`).toBe(dx)
      expect(Math.sign(Math.round(rect.y - center.y)), `${name}의 세로`).toBe(dy)
      expect(await cutOf(exitButton(page, name)), `${name}의 넘침`).toBe(0)
    }

    const [south, up, down, other] = [
      await rectOf(exitButton(page, '남')),
      await rectOf(exitButton(page, '위')),
      await rectOf(exitButton(page, '밑')),
      await rectOf(exitButton(page, '휴게실')),
    ]
    expect(up.y).toBeGreaterThan(south.y + south.height)
    expect(down.y).toBe(up.y)
    expect(down.x).toBeGreaterThan(up.x + up.width)
    expect(other.y).toBeGreaterThan(up.y + up.height)
  })
}

for (const size of ['normal', 'larger'] as const) {
  test(`${size}: 두 줄을 넘는 이름은 줄마다 상자의 왼쪽 끝에서 시작하고, 한 줄인 이름은 칸의 가운데 있다`, async ({
    page,
  }) => {
    // 브라우저는 줄의 자리를 먼저 정하고 `…`를 붙인다. 줄이 상자 안쪽에서 시작하면 그만큼 `…`가 끝에서 잘린다.
    // 잘린 `…`는 scrollWidth에 잡히지 않아 줄이 시작하는 자리를 잰다.
    const wide = [
      '주택가의 어느 골목길 안쪽 막다른 곳',
      LONG,
      '가나다라마바사아자차카타파하가나다라',
    ]
    await openGame(
      page,
      DESKTOP,
      size,
      makeRoom({ ...emptyRoom, exits: ['북', '서', '남', '동'], exitPlaces: [...wide, '성문'] }),
    )
    const placeOf = (name: string) => exitButton(page, name).locator('> span').last()
    const lineStarts = (name: string) =>
      placeOf(name).evaluate((it) => {
        const text = it.firstChild
        if (!(text instanceof Text)) throw new Error('이름이 없다')
        const range = document.createRange()
        const starts = new Map<number, number>()
        for (let index = 0; index < text.length; index += 1) {
          range.setStart(text, index)
          range.setEnd(text, index + 1)
          const { top, left } = range.getBoundingClientRect()
          if (!starts.has(top)) starts.set(top, left - it.getBoundingClientRect().left)
        }
        return [...starts.values()]
      })
    for (const name of ['북', '서', '남']) {
      const starts = await lineStarts(name)
      expect(starts.length, `${name}의 줄 수`).toBeGreaterThan(2)
      expect(Math.max(...starts.map(Math.abs)), `${name}의 줄이 시작하는 자리`).toBeLessThan(1)
    }

    const [cell, place] = [await rectOf(exitButton(page, '동')), await rectOf(placeOf('동'))]
    const middle = (rect: typeof cell) => rect.x + rect.width / 2
    expect(Math.abs(middle(place) - middle(cell))).toBeLessThanOrEqual(1)
  })
}

test('출구가 없는 줄은 접고, 줄이 하나여도 잇는 선이 보인다', async ({ page }) => {
  await openGame(page, DESKTOP, 'normal', corridor)

  expect((await rectOf(exitList(page))).height).toBe(56)
  const [center, west, line] = [
    await rectOf(here(page, '무한의 광장')),
    await rectOf(exitButton(page, '서')),
    await rectOf(exitList(page).locator('line')),
  ]
  // 높이가 0인 svg는 그려지지 않는다.
  expect((await rectOf(exitList(page).locator('svg'))).height).toBeGreaterThan(0)
  expect(line.x).toBeLessThan(west.x + west.width)
  expect(line.x + line.width).toBeGreaterThan(center.x)
  expect(Math.abs(line.y + line.height / 2 - (west.y + west.height / 2))).toBeLessThanOrEqual(1)
})

test('모르는 곳은 테두리가 점선이다', async ({ page }) => {
  await openGame(page, DESKTOP, 'normal')
  const borderOf = (name: string) =>
    exitButton(page, name).evaluate((it) => getComputedStyle(it).borderTopStyle)

  for (const name of ['북', '밑', '문']) expect(await borderOf(name), name).toBe('dashed')
  for (const name of ['서', '위', '휴게실']) expect(await borderOf(name), name).toBe('solid')
})

test('연결이 끊겨 못 쓰는 동안에는 모르는 출구도 아는 출구와 같은 색이고 점선만 남는다', async ({
  page,
}) => {
  const game = await openGame(page, DESKTOP, 'normal')
  const looksOf = (names: readonly string[]) =>
    Promise.all(
      names.map((name) =>
        exitButton(page, name).evaluate((it) => {
          const { color, backgroundColor, borderTopStyle } = getComputedStyle(it)
          return { color, backgroundColor, borderTopStyle }
        }),
      ),
    )
  // 다시 붙지 못하게 해 끊긴 채로 둔다.
  await page.routeWebSocket('**/game', (socket) => socket.close())
  await game.close()
  await expect(exitButton(page, '북')).toBeDisabled()

  const [unknown, known] = await looksOf(['북', '서'])
  expect(unknown).toEqual({ ...known, borderTopStyle: 'dashed' })
})

test('이동해 누른 버튼이 사라지면 초점이 출구 칸에 남는다', async ({ page }) => {
  const game = await openGame(page, DESKTOP, 'normal')

  for (const [name, next] of [
    ['동', corridor],
    ['서', fullRoom],
  ] as const) {
    await exitButton(page, name).press('Enter')
    await expect.poll(() => game.frames.at(-1)).toMatchObject({ direction: name })
    game.send(roomEvent(next))
    await expect(here(page, next.name)).toBeVisible()
    if (next === corridor) await expect(exitList(page)).toBeFocused()
    else await expect(exitButton(page, name)).toBeFocused()
    // 초점은 그 자리에서 이어진다.
    await page.keyboard.press('Tab')
    await expect(exitList(page).locator(':focus')).toHaveCount(1)
  }
})

test('폭 320px `더 크게`에서 화면도 방 패널도 가로로 넘치지 않는다', async ({ page }) => {
  await openGame(page, SMALL_PHONE, 'larger')

  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  const panel = page.locator('div:has(> section[aria-label="방"])')
  expect(await panel.evaluate((it) => it.scrollWidth - it.clientWidth)).toBe(0)
  for (const button of await exitList(page).getByRole('button').all()) {
    const rect = await rectOf(button)
    expect(rect.x).toBeGreaterThanOrEqual(0)
    expect(rect.x + rect.width).toBeLessThanOrEqual(320)
  }
})
