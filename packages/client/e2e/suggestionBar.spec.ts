import { expect, test } from '@playwright/test'
import { PROTOCOL_VERSION, type ServerEvent } from 'shared/protocol'

import { inventorySnapshotEvent } from '../src/test/inventoryFixtures.testutil'
import { makeRoom, roomEvent } from '../src/test/roomFixtures.testutil'
import { makeStats, statsEvent } from '../src/test/statsFixtures.testutil'

// 이야기 버튼의 자리 e2e — 좁은 화면에서 누르기 전에 받는 사람이 보이는지는 jsdom이 모른다. 방에 다른 사람이 있어야
// 하므로 logTables.spec.ts처럼 게임 소켓을 가짜 서버로 바꾼다. compose 스택과 dev 로그인이 없어도 된다.

const PHONE = { width: 390, height: 844 }
const NAME = '제갈공명이'

const ENTRY: readonly ServerEvent[] = [
  { type: 'system:hello', protocolVersion: PROTOCOL_VERSION },
  { type: 'session:entered', characterId: 'c1' },
  roomEvent(
    makeRoom({
      occupants: [
        { characterId: 'c1', name: '용사' },
        { characterId: 'c2', name: NAME },
      ],
    }),
  ),
  statsEvent(makeStats()),
  inventorySnapshotEvent('entry', []),
]

// `따`는 동작 `따라`의 앞부분이라 이야기 앞에 버튼이 하나 더 있다.
for (const rest of ['안녕하세요', '따']) {
  test(`좁은 화면: \`${rest}\`를 이어 쓰면 받는 사람을 적은 이야기 버튼이 스크롤하지 않아도 다 보인다`, async ({
    page,
  }) => {
    await page.routeWebSocket('**/game', (socket) => {
      for (const event of ENTRY) socket.send(JSON.stringify(event))
    })
    await page.setViewportSize(PHONE)
    await page.goto('/')
    await page.getByRole('textbox', { name: '명령' }).fill(`${NAME} ${rest}`)
    const bar = page.getByRole('group', { name: '이어 쓸 말' })
    const tell = bar.getByRole('button', { name: `${NAME}에게 이야기`, exact: true })
    await expect(tell).toBeVisible()
    await page.evaluate(() => document.fonts.ready)

    expect(await bar.evaluate((it) => it.scrollLeft)).toBe(0)
    // 버튼 줄은 넘친 것을 잘라 내므로 화면이 아니라 줄의 안쪽에 있는지 본다.
    const [barBox, tellBox] = [await bar.boundingBox(), await tell.boundingBox()]
    if (barBox === null || tellBox === null) throw new Error('보이지 않는 요소다')
    expect(tellBox.x).toBeGreaterThanOrEqual(barBox.x)
    expect(tellBox.x + tellBox.width).toBeLessThanOrEqual(barBox.x + barBox.width)
    expect(barBox.x + barBox.width).toBeLessThanOrEqual(PHONE.width)
  })
}
