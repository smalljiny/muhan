import { expect, test, type Page } from '@playwright/test'
import type { ServerEvent } from 'shared/protocol'

import { makeRoom, roomEvent } from '../src/test/roomFixtures.testutil'
import { serveGame } from './fakeGameServer'
import { centerOf } from './regionMapScreen'
import { pause } from './touchPress'

// 터치 화면의 출구 줄을 이어 두드리는 e2e — 방이 바뀐 뒤 누르던 자리에 어느 출구가 오는지는 실제 배치가 정해 jsdom이
// 모른다. 게임 소켓은 가짜 서버다.

const PHONE = { width: 390, height: 664 }

const ENTRY: readonly ServerEvent[] = [
  { type: 'session:entered', characterId: 'c1' },
  roomEvent(makeRoom({ exits: ['북', '동'] })),
]
const nextRoom = (...exits: string[]) => roomEvent(makeRoom({ roomId: 2, exits }))
const move = (direction: string) => ({ type: 'world:move', direction })
/** 방이 바뀐 뒤에 더 누르는 수. */
const MORE = 10
const tenOf = (name: string) => Array.from({ length: MORE }, () => name)

test.use({ hasTouch: true })

/** `북`과 `동`이 있는 방에 들어가 `북`의 자리를 잰다. frames에는 이동만 담는다. */
async function enter(page: Page) {
  const server = await serveGame(page, ENTRY, ({ type }) => type === 'world:move')
  await page.setViewportSize(PHONE)
  await page.goto('/')
  const north = page.getByRole('group', { name: '이동' }).getByRole('button', { name: '북' })
  await expect(north).toBeEnabled()
  await page.evaluate(() => document.fonts.ready)
  return { ...server, spot: await centerOf(north) }
}

/**
 * 같은 자리에 온 것을 100ms마다 누른다. 출구 줄이 바뀐 뒤 more번을 더 누르면 끝내고, 모두 100번을 넘지 않는다. 누른
 * 버튼의 이름을 줄이 바뀌기 전과 뒤로 나눠 돌려준다. 러너가 느려도 누른 간격이 벌어지지 않게 페이지 안에서 두드린다.
 * detail이 1인 까닭은 pressTwice와 같다.
 */
const drum = (page: Page, spot: Readonly<{ x: number; y: number }>) =>
  page.evaluate(
    async ({ x, y, more }) => {
      const rowText = () => document.querySelector('[role="group"][aria-label="이동"]')?.textContent
      const first = rowText()
      const before: (string | undefined)[] = []
      const after: (string | undefined)[] = []
      while (after.length < more && before.length + after.length < 100) {
        const target = document.elementFromPoint(x, y)
        const pressed = rowText() === first ? before : after
        pressed.push(target?.closest('button')?.textContent)
        const click = new MouseEvent('click', {
          bubbles: true,
          cancelable: true,
          detail: 1,
          clientX: x,
          clientY: y,
        })
        target?.dispatchEvent(click)
        await new Promise((done) => setTimeout(done, 100))
      }
      return { before, after }
    },
    { ...spot, more: MORE },
  )

/** `북`을 이어 두드리다 첫 이동이 나가면 room으로 옮긴다. */
async function drumInto(
  page: Page,
  { frames, send, spot }: Awaited<ReturnType<typeof enter>>,
  room: ServerEvent,
) {
  const drumming = drum(page, spot)
  await expect.poll(() => frames.length).toBeGreaterThan(0)
  send(room)
  return drumming
}

test('누르던 자리로 온 다른 출구는 이어 두드려도 나가지 않고, 쉰 뒤에 누르면 나간다', async ({
  page,
}) => {
  const game = await enter(page)
  const { before, after } = await drumInto(page, game, nextRoom('동', '남'))
  expect(after).toEqual(tenOf('동'))
  const sent = before.map(() => move('북'))
  await expect.poll(() => game.frames).toEqual(sent)

  // `동`이 막힌 것임을, 쉬었다가 같은 자리를 눌러 확인한다.
  await pause(page)
  await page.touchscreen.tap(game.spot.x, game.spot.y)
  await expect.poll(() => game.frames).toEqual([...sent, move('동')])
})

test('누르던 자리에 같은 출구가 있으면 누른 만큼 나간다', async ({ page }) => {
  const game = await enter(page)
  const { before, after } = await drumInto(page, game, nextRoom('북', '남'))
  expect(after).toEqual(tenOf('북'))
  await expect.poll(() => game.frames).toEqual([...before, ...after].map(() => move('북')))
})
