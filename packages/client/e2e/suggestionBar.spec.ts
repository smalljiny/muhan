import { expect, test } from '@playwright/test'
import type { ServerEvent } from 'shared/protocol'

import { inventorySnapshotEvent } from '../src/test/inventoryFixtures.testutil'
import { makeRoom, roomEvent } from '../src/test/roomFixtures.testutil'
import { makeSpell, spellsEvent } from '../src/test/spellFixtures.testutil'
import { makeStats, statsEvent } from '../src/test/statsFixtures.testutil'
import { serveGame } from './fakeGameServer'

// 이야기 버튼의 자리 e2e — 좁은 화면에서 누르기 전에 받는 사람이 보이는지는 jsdom이 모른다. 방에 다른 사람이 있어야
// 하므로 logTables.spec.ts처럼 게임 소켓을 가짜 서버로 바꾼다. compose 스택과 dev 로그인이 없어도 된다.
// 줄이 처음으로 되돌아가 손가락 밑에 다른 대상이 온 것도 레이아웃이 있어야 볼 수 있다.

const PHONE = { width: 390, height: 844 }
/** `따`의 이야기 버튼을 보는 폭. 좁은 화면의 줄에서 `주문`이 빠져 남은 만큼 390px에서 줄였다. */
const NARROW_PHONE = { width: 360, height: 844 }
const NAME = '제갈공명이'

const ENTRY: readonly ServerEvent[] = [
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
    await serveGame(page, ENTRY)
    await page.setViewportSize(NARROW_PHONE)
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
    expect(barBox.x + barBox.width).toBeLessThanOrEqual(NARROW_PHONE.width)
  })
}

test('좁은 화면: 밀어 둔 줄이 처음으로 돌아가 손가락 밑에 온 대상에게는 바로 걸리지 않는다', async ({
  page,
}) => {
  // 첫 이름의 길이는 처음으로 돌아간 줄에서 손가락이 둘째 버튼의 안쪽에 오게 정했다.
  const creatures = ['회색늑대', '호랑이', '멧돼지', '구렁이', '두꺼비', '독수리'].map(
    (name, index) => ({ instanceId: `m${index + 1}`, name, level: 3, unkillable: false }),
  )
  const roomOf = (count: number) =>
    roomEvent(makeRoom({ creatures: creatures.slice(0, count), occupants: [], items: [] }))
  const { frames, send } = await serveGame(
    page,
    [
      { type: 'session:entered', characterId: 'c1' },
      roomOf(creatures.length),
      statsEvent(makeStats()),
      inventorySnapshotEvent('entry', []),
      spellsEvent(makeSpell({ name: '삭풍', targets: ['creature'] })),
    ],
    ({ type }) => type === 'progress:cast',
  )
  await page.setViewportSize(PHONE)
  await page.goto('/')
  await page.getByRole('textbox', { name: '명령' }).fill('삭풍')
  const bar = page.getByRole('group', { name: '이어 쓸 말' })
  const last = bar.getByRole('button', { name: '독수리에게 주문' })
  await page.evaluate(() => document.fonts.ready)
  await last.scrollIntoViewIfNeeded()
  expect(await bar.evaluate((it) => it.scrollLeft)).toBeGreaterThan(0)
  const box = await last.boundingBox()
  if (box === null) throw new Error('보이지 않는 요소다')
  const finger = [box.x + box.width / 2, box.y + box.height / 2] as const

  send(roomOf(creatures.length - 1))
  await expect(last).toHaveCount(0)
  await page.mouse.click(...finger)

  expect(await bar.evaluate((it) => it.scrollLeft)).toBe(0)
  // 앞의 누름이 빗나간 것이 아니라 막힌 것임을, 쉬었다가 같은 자리를 눌러 확인한다.
  const under = await page.evaluate(
    ([x, y]) => document.elementFromPoint(x, y)?.closest('button')?.textContent,
    finger,
  )
  const target = creatures.find(({ name }) => under === `${name}에게 주문`)
  expect(target).toBeDefined()
  expect(frames).toEqual([])
  await page.waitForTimeout(800)
  await page.mouse.click(...finger)
  await expect
    .poll(() => frames)
    .toEqual([{ type: 'progress:cast', spell: '삭풍', instanceId: target?.instanceId }])
})
