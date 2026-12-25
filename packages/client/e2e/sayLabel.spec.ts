import { expect, test, type Page } from '@playwright/test'

import { makeRoom, roomEvent } from '../src/test/roomFixtures.testutil'
import { serveGame } from './fakeGameServer'

// 말하기로 나가는 줄의 보내는 버튼 e2e — 이름이 바뀌어도 자리와 크기가 그대로인지, 색이 맞는지 본다. jsdom에는
// 레이아웃과 스타일이 없다.

/** `--color-action`, `--color-chat`, `--color-bg`. */
const ACTION = 'rgb(242, 211, 94)'
const CHAT = 'rgb(127, 212, 220)'
const DARK = 'rgb(11, 14, 19)'

/** 글자 크기를 `더 크게`로 골라 둔 채로 게임에 들어간 화면. */
async function enter(page: Page, width: number) {
  await page.addInitScript(() => localStorage.setItem('muhan:textSize:v1', 'larger'))
  await serveGame(page, [
    { type: 'session:entered', characterId: 'c1' },
    roomEvent(makeRoom({ exits: ['동', '북'] })),
  ])
  await page.setViewportSize({ width, height: 844 })
  await page.goto('/')
  await expect(page.getByRole('button', { name: '도망', exact: true })).toBeEnabled()
  await page.evaluate(() => document.fonts.ready)

  const input = page.getByRole('textbox', { name: '명령' })
  // 이름이 바뀌므로 이름으로 찾지 않는다.
  const send = page.locator('form', { has: input }).getByRole('button')
  const rects = async () => [await input.boundingBox(), await send.boundingBox()]
  const colors = () =>
    send.evaluate((it) => {
      const { backgroundColor, color } = getComputedStyle(it)
      return { backgroundColor, color }
    })
  return { input, send, rects, colors }
}

for (const width of [320, 390, 1440]) {
  test(`폭 ${width}px, 더 크게: 말하기 줄이면 이름과 색만 바뀌고 자리와 크기는 그대로다`, async ({
    page,
  }) => {
    const { input, send, rects, colors } = await enter(page, width)
    await input.fill('북')
    await expect(send).toHaveText('보내기')
    const before = await rects()
    expect(before).not.toContain(null)
    expect(await colors()).toEqual({ backgroundColor: ACTION, color: DARK })

    await input.press('End')
    await input.press('Space')
    await expect(send).toHaveText('말하기')
    expect(await rects()).toEqual(before)
    expect(await colors()).toEqual({ backgroundColor: CHAT, color: DARK })

    await input.press('Backspace')
    await expect(send).toHaveText('보내기')
    expect(await rects()).toEqual(before)
    expect(await colors()).toEqual({ backgroundColor: ACTION, color: DARK })
  })
}

test('연결이 끊긴 동안에는 말하기 줄이어도 버튼이 똑같이 흐리다', async ({ page }) => {
  const { input, send, colors } = await enter(page, 390)
  // 다음에 보내는 때 연결이 끊기게 한다.
  await page.evaluate(() => {
    WebSocket.prototype.send = function () {
      this.close()
    }
  })
  await page.getByRole('button', { name: '도망', exact: true }).click()
  await expect(send).toBeDisabled()

  await input.fill('북')
  await expect(send).toHaveText('보내기')
  const plain = await colors()
  expect(plain.backgroundColor).not.toBe(ACTION)

  await input.fill('북 ')
  await expect(send).toHaveText('말하기')
  expect(await colors()).toEqual(plain)
})
