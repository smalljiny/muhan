import { expect, test } from '@playwright/test'
import type { ServerEvent } from 'shared/protocol'

import { inventorySnapshotEvent } from '../src/test/inventoryFixtures.testutil'
import { makeRoom, roomEvent } from '../src/test/roomFixtures.testutil'
import { makeStats, statsEvent } from '../src/test/statsFixtures.testutil'
import { serveGame } from './fakeGameServer'

// 직업과 방에 따른 버튼 e2e(context-aware-buttons 스펙 G4~G6) — 접속한 채로 직업과 방이 바뀔 때 `수련`과 `잠력격발`이
// 나타나고 사라지는지 본다. 직업을 무적과 초인까지 올려야 하므로 게임 소켓을 가짜 서버로 바꾼다. 조건의 나머지 조합과
// 막 옮겨 온 버튼의 누름은 단위 테스트가 본다.

const FIRST_CLASS = 1
const INVINCIBLE = 9
const TRANSCENDENT = 10

const plainRoom = makeRoom({ roomId: 1, trainingClass: null })
const trainingRoom = makeRoom({ roomId: 2, trainingClass: FIRST_CLASS })
const otherPlainRoom = makeRoom({ roomId: 3, trainingClass: null })
const classEvent = (value: number) => statsEvent(makeStats({ class: value }))

const ENTRY: readonly ServerEvent[] = [
  { type: 'session:entered', characterId: 'c1' },
  roomEvent(plainRoom),
  classEvent(FIRST_CLASS),
  inventorySnapshotEvent('entry', []),
]

test('직업과 방이 바뀌면 다시 접속하지 않아도 수련과 잠력격발이 나타나고 사라진다', async ({
  page,
}) => {
  const { send, opened } = await serveGame(page, ENTRY)
  await page.goto('/')
  const roomPanel = page.locator('section[aria-label="방"]')
  // 셋 가운데 보이는 것을 차례까지 한 번에 견준다. `숨어`가 늘 있어, 줄이 그려지기 전에는 통과하지 않는다.
  const buttons = page
    .getByRole('group', { name: '이어 쓸 말' })
    .getByRole('button', { name: /^(숨어|수련|잠력격발)$/ })

  await test.step('직업 1, 보통 방 → 둘 다 없다', async () => {
    // 직업이나 방을 아직 몰라도 둘 다 없으므로, 둘 다 받은 뒤에 본다.
    await expect(roomPanel).toHaveAttribute('data-room-id', '1')
    await expect(page.getByRole('region', { name: '스탯' })).toContainText('체력')
    await expect(buttons).toHaveText(['숨어'])
  })
  const sockets = opened()

  await test.step('직업 1, 직업 1의 수련장 → 수련만 있다', async () => {
    send(roomEvent(trainingRoom))
    await expect(buttons).toHaveText(['숨어', '수련'])
  })

  await test.step('무적(직업 9), 같은 수련장 → 둘 다 있다', async () => {
    send(classEvent(INVINCIBLE))
    await expect(buttons).toHaveText(['숨어', '수련', '잠력격발'])
  })

  await test.step('초인(직업 10), 같은 수련장 → 잠력격발만 있다', async () => {
    send(classEvent(TRANSCENDENT))
    await expect(buttons).toHaveText(['숨어', '잠력격발'])
  })

  await test.step('초인(직업 10), 보통 방 → 잠력격발만 있다', async () => {
    send(roomEvent(otherPlainRoom))
    // 버튼이 앞과 같으므로 방이 바뀐 것을 먼저 확인한다.
    await expect(roomPanel).toHaveAttribute('data-room-id', '3')
    await expect(buttons).toHaveText(['숨어', '잠력격발'])
  })

  expect(opened(), '도중에 다시 접속했다').toBe(sockets)
})
