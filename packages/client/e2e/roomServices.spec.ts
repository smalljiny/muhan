import { expect, test, type Locator } from '@playwright/test'

import { TEXT_SIZES } from '../src/components/textSizeStorage'
import { makeCreatures, makeRoom, roomEvent } from '../src/test/roomFixtures.testutil'
import { makeStats, statsEvent } from '../src/test/statsFixtures.testutil'
import { serveGame } from './fakeGameServer'
import { rectOf, saveTextSize } from './screenFit'
import { expectTouchable } from './touchPress'

// 시설의 명령 버튼 e2e — 좁은 터치 화면에서 줄을 밀지 않아도 보이는지는 jsdom이 모른다. 우체국의 버튼과 은행에서 나가는
// 프레임은 App.roomServices.test.tsx가 본다. 게임 소켓은 가짜 서버다.

const PHONE = { width: 390, height: 664 }
/** 넘친 줄의 끝에서 흐려지는 폭(SuggestionBar.module.css). */
const FADE = 24
/** 이름 버튼이 셋 나오는 방. */
const CROWD = { creatures: makeCreatures(['들쥐', '토끼', '여우']), occupants: [], items: [] }
const STREET = roomEvent(makeRoom({ ...CROWD, roomId: 1 }))
const SHOP = roomEvent(makeRoom({ ...CROWD, roomId: 2, services: ['shop'] }))
const BANK = roomEvent(makeRoom({ ...CROWD, roomId: 3, services: ['bank'] }))

test.use({ hasTouch: true })

/** 줄을 밀지 않은 채로 버튼이 줄 끝의 흐린 자리 앞에 다 있다. */
async function expectClear(bar: Locator, button: Locator) {
  expect(await bar.evaluate((it) => it.scrollLeft)).toBe(0)
  // 줄은 넘친 것을 잘라 내므로 화면이 아니라 줄의 안쪽에 있는지 본다.
  const [barBox, box] = [await rectOf(bar), await rectOf(button)]
  expect(box.x).toBeGreaterThanOrEqual(barBox.x)
  expect(box.x + box.width).toBeLessThanOrEqual(barBox.x + barBox.width - FADE)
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
}
