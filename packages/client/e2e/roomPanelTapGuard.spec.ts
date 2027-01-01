import { expect, test, type Page } from '@playwright/test'
import type { ServerEvent } from 'shared/protocol'

import { makeCreatures, makeRoom, roomEvent } from '../src/test/roomFixtures.testutil'
import { serveGame } from './fakeGameServer'
import { centerOf } from './regionMapScreen'
import { pickMenu } from './screenFit'
import { pause } from './touchPress'

// 터치 화면의 방 패널에서 `공격`을 이어 두드리는 e2e — 몬스터가 사라진 뒤 누르던 자리에 어느 행이 오는지는 실제 배치가
// 정해 jsdom이 모른다. 게임 소켓은 가짜 서버다.

const PHONE = { width: 390, height: 664 }

// 패널은 화면 아래에 붙는다. 내용이 짧으면 첫 행이 사라질 때 다음 행이 올라오지 않으므로, 넘치도록 몬스터를 많이 둔다.
const CREATURES = makeCreatures(['해적', '상인', '늑대', '산적', '들쥐', '거미', '박쥐', '여우'])
const roomWith = (creatures: typeof CREATURES) => roomEvent(makeRoom({ creatures }))
const ENTRY: readonly ServerEvent[] = [
  { type: 'session:entered', characterId: 'c1' },
  roomWith(CREATURES),
]
const attack = (instanceId: string) => ({ type: 'combat:attack', instanceId })
/** 첫 몬스터가 사라진 뒤에 더 누르는 수. */
const MORE = 10

test.use({ hasTouch: true })

/** 내용이 패널보다 길고 스크롤은 맨 위에 있다. */
async function expectOverflowsAtTop(page: Page): Promise<void> {
  const { hidden, top } = await page
    .locator('#room-panel')
    .evaluate((it) => ({ hidden: it.scrollHeight - it.clientHeight, top: it.scrollTop }))
  expect(hidden).toBeGreaterThan(0)
  expect(top).toBe(0)
}

/** 방 패널을 열어 첫 몬스터의 `공격` 자리를 잰다. frames에는 공격만 담는다. */
async function enter(page: Page) {
  const server = await serveGame(page, ENTRY, ({ type }) => type === 'combat:attack')
  await page.setViewportSize(PHONE)
  await page.goto('/')
  await page.evaluate(() => document.fonts.ready)
  await pickMenu(page, '방')
  const first = page.locator('#room-panel [data-instance-id="m0"]').getByRole('button')
  await expect(first).toBeEnabled()
  await expect(first).toBeInViewport({ ratio: 1 })
  await expectOverflowsAtTop(page)
  return { ...server, spot: await centerOf(first) }
}

/**
 * 같은 자리에 온 것을 100ms마다 누른다. 첫 몬스터의 행이 사라진 뒤 more번을 더 누르면 끝내고, 모두 100번을 넘지 않는다.
 * 누른 버튼의 글과 그 행의 instanceId를 사라지기 전과 뒤로 나눠 돌려준다. 페이지 안에서 두드리는 까닭은
 * exitTapGuard.spec.ts와, detail이 1인 까닭은 pressTwice와 같다.
 */
const drum = (page: Page, spot: Readonly<{ x: number; y: number }>) =>
  page.evaluate(
    async ({ x, y, more }) => {
      const pressOnce = () => {
        const target = document.elementFromPoint(x, y)
        const row = target?.closest('[data-instance-id]')
        const pressed = {
          label: target?.closest('button')?.textContent,
          id: row?.getAttribute('data-instance-id'),
        }
        const click = new MouseEvent('click', {
          bubbles: true,
          cancelable: true,
          detail: 1,
          clientX: x,
          clientY: y,
        })
        target?.dispatchEvent(click)
        return pressed
      }
      const before: ReturnType<typeof pressOnce>[] = []
      const after: ReturnType<typeof pressOnce>[] = []
      while (after.length < more && before.length + after.length < 100) {
        const alive = document.querySelector('#room-panel [data-instance-id="m0"]') !== null
        const presses = alive ? before : after
        presses.push(pressOnce())
        await new Promise((done) => setTimeout(done, 100))
      }
      return { before, after }
    },
    { ...spot, more: MORE },
  )

test('누르던 자리로 온 다른 몬스터의 공격은 이어 두드려도 나가지 않고, 쉰 뒤에 누르면 나간다', async ({
  page,
}) => {
  const { frames, send, spot } = await enter(page)
  const drumming = drum(page, spot)
  await expect.poll(() => frames.length).toBeGreaterThan(0)
  send(roomWith(CREATURES.slice(1)))
  const { before, after } = await drumming

  await expectOverflowsAtTop(page)
  expect(after).toEqual(Array.from({ length: MORE }, () => ({ label: '공격', id: 'm1' })))
  const sent = before.map(() => attack('m0'))
  await expect.poll(() => frames).toEqual(sent)

  // `m1`의 공격이 막힌 것임을, 쉬었다가 같은 자리를 눌러 확인한다.
  await pause(page)
  await page.touchscreen.tap(spot.x, spot.y)
  await expect.poll(() => frames).toEqual([...sent, attack('m1')])
})
