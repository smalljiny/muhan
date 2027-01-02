import { expect, test, type Locator } from '@playwright/test'

import { TEXT_SIZES } from '../src/components/textSizeStorage'
import { makeCreatures, makeRoom, roomEvent } from '../src/test/roomFixtures.testutil'
import { makeStats, statsEvent } from '../src/test/statsFixtures.testutil'
import { serveGame } from './fakeGameServer'
import { rectOf, saveTextSize } from './screenFit'
import { expectTouchable, pause } from './touchPress'

// 시설의 명령 버튼 e2e — 상점, 은행, 게시판의 버튼이 좁은 터치 화면에서 줄을 밀지 않아도 보이는지는 jsdom이 모른다. 우체국에서
// 이름을 쓰고 입력줄을 닫은 때의 `편지보내기`도 본다. 우체국의 `편지받기`와 은행, 게시판의 `써`에서 나가는 프레임은
// App.roomServices.test.tsx가 본다. 게임 소켓은 가짜 서버다.

const PHONE = { width: 390, height: 664 }
/** 넘친 줄의 끝에서 흐려지는 폭(SuggestionBar.module.css). */
const FADE = 24
/** 이름 버튼이 셋 나오는 방. */
const CROWD = { creatures: makeCreatures(['들쥐', '토끼', '여우']), occupants: [], items: [] }
const STREET = roomEvent(makeRoom({ ...CROWD, roomId: 1 }))
const SHOP = roomEvent(makeRoom({ ...CROWD, roomId: 2, services: ['shop'] }))
const BANK = roomEvent(makeRoom({ ...CROWD, roomId: 3, services: ['bank'] }))
const BOARD = roomEvent(makeRoom({ ...CROWD, roomId: 4, services: ['board'] }))
const POST = roomEvent(makeRoom({ ...CROWD, roomId: 5, services: ['post'] }))

test.use({ hasTouch: true })

/** 줄을 밀지 않은 채로 버튼이 줄의 끝에서 `trimmed`만큼 뺀 곳 안에 다 있다. 정하지 않으면 흐린 자리 앞이다. */
async function expectClear(bar: Locator, button: Locator, trimmed = FADE) {
  expect(await bar.evaluate((it) => it.scrollLeft)).toBe(0)
  // 줄은 넘친 것을 잘라 내므로 화면이 아니라 줄의 안쪽에 있는지 본다.
  const [barBox, box] = [await rectOf(bar), await rectOf(button)]
  expect(box.x).toBeGreaterThanOrEqual(barBox.x)
  expect(box.x + box.width).toBeLessThanOrEqual(barBox.x + barBox.width - trimmed)
}

for (const { id: size, label } of TEXT_SIZES) {
  test(`폭 390px, 글자 크기 ${label}: 줄을 밀지 않아도 품목과 잔액이 또렷하고, 품목을 누르면 품목을 청한다`, async ({
    page,
  }) => {
    await saveTextSize(page, size)
    const { frames, send } = await serveGame(
      page,
      [{ type: 'session:entered', characterId: 'c1' }, STREET, statsEvent(makeStats())],
      ({ type }) => type.startsWith('item:'),
    )
    await page.setViewportSize(PHONE)
    await page.goto('/')
    const bar = page.getByRole('group', { name: '이어 쓸 말' })
    const command = (name: string) => bar.getByRole('button', { name, exact: true })
    await expect(command('여우')).toBeVisible()
    await expect(command('품목')).toHaveCount(0)
    await page.evaluate(() => document.fonts.ready)

    send(BANK)
    await expect(command('잔액')).toBeVisible()
    await expectClear(bar, command('잔액'))

    send(SHOP)
    await expect(command('품목')).toBeVisible()
    await expectClear(bar, command('품목'))
    await expectTouchable(command('품목'))

    await command('품목').tap()
    await expect.poll(() => frames).toEqual([{ type: 'item:shop', action: 'list' }])
  })

  test(`폭 390px, 글자 크기 ${label}: 줄을 밀지 않아도 게시판이 다 보이고, 누르면 목록을 청한다`, async ({
    page,
  }) => {
    await saveTextSize(page, size)
    const { frames, send } = await serveGame(
      page,
      [{ type: 'session:entered', characterId: 'c1' }, STREET, statsEvent(makeStats())],
      ({ type }) => type.startsWith('board:'),
    )
    await page.setViewportSize(PHONE)
    await page.goto('/')
    const bar = page.getByRole('group', { name: '이어 쓸 말' })
    const command = (name: string) => bar.getByRole('button', { name, exact: true })
    await expect(command('여우')).toBeVisible()
    await expect(command('게시판')).toHaveCount(0)
    await page.evaluate(() => document.fonts.ready)

    send(BOARD)
    await expect(command('게시판')).toBeVisible()
    // 더 크게에서는 글자가 커져 버튼의 끝이 흐린 자리에 걸린다. 그래도 줄 안에는 다 있다.
    await expectClear(bar, command('게시판'), size === 'larger' ? 0 : FADE)
    await expectTouchable(command('게시판'))

    await command('게시판').tap()
    await expect.poll(() => frames).toEqual([{ type: 'board:list' }])
  })
}

test('폭 390px, 글자 크기 보통: 우체국에서 세 글자 이름을 쓰고 닫으면 줄을 밀지 않아도 편지보내기가 또렷하고, 누르면 그 이름으로 편지를 쓴다', async ({
  page,
}) => {
  await saveTextSize(page, 'normal')
  const { frames } = await serveGame(
    page,
    [{ type: 'session:entered', characterId: 'c1' }, POST, statsEvent(makeStats())],
    ({ type }) => type.startsWith('mail:'),
  )
  await page.setViewportSize(PHONE)
  await page.goto('/')
  await page.getByRole('button', { name: '입력', exact: true }).tap()
  await page.getByRole('textbox', { name: '명령' }).fill('홍길동')
  // `닫기`는 `입력`의 자리에 온다. 바로 두드리면 이어 누른 것으로 본다.
  await pause(page)
  await page.getByRole('button', { name: '닫기', exact: true }).tap()
  const bar = page.getByRole('group', { name: '이어 쓸 말' })
  const mail = bar.getByRole('button', { name: '편지보내기', exact: true })
  await page.evaluate(() => document.fonts.ready)

  await expect(mail).toBeVisible()
  await expectClear(bar, mail)
  await expectTouchable(mail)

  await mail.tap()
  await expect.poll(() => frames).toEqual([{ type: 'mail:compose', recipient: '홍길동' }])
})
