import { expect, test } from '@playwright/test'

import { enterAsSeedCharacter, HANDSHAKE_TIMEOUT, loginWithDevCookie } from './session'
import { COMPOSE_TIMEOUT_MS, READY_TIMEOUT_MS, resetStack } from './stackReset'

// 이야기 상대 e2e(context-aware-buttons 스펙 G1, G2) — 실제 서버가 보낸 방 정보로 해칠 수 없는 몬스터가 `이야기 상대`에
// 나오고, `대화`를 누르면 그 대상의 답이 로그에 나오는지 본다.
//
// 대상은 시작 방(1번)에서 `밑`으로 한 번 가면 있는 광장(1001번)의 `계석치무`다. 시드 캐릭터는 마지막 위치에
// 저장되므로 suggestions.spec.ts처럼 compose 스택을 매 시도 재생성해 1번 방에서 출발한다.
// 단언은 web-first assertion(자동 재시도)으로 기다린다.

const STACK_RESET_TIMEOUT = COMPOSE_TIMEOUT_MS + READY_TIMEOUT_MS + 30_000
const START_ROOM_ID = '1'
const PLAZA_ROOM_ID = '1001'
const PARTNER_NAME = '계석치무'

test.beforeAll(async () => {
  test.setTimeout(STACK_RESET_TIMEOUT)
  await resetStack()
})

test.beforeEach(async ({ page }) => {
  await loginWithDevCookie(page)
})

test('이야기 상대: 광장의 계석치무에게는 공격이 없고, 대화를 누르면 답이 로그에 나온다', async ({
  page,
}) => {
  const roomPanel = page.locator('section[aria-label="방"]')
  const log = page.getByRole('log', { name: '기록' })
  const commandTexts = log.locator('li[data-command] code')
  const replies = log.locator('li[data-event-type="talk:replied"]')
  const partnerRow = roomPanel
    .getByRole('list', { name: '이야기 상대' })
    .getByRole('listitem')
    .filter({ hasText: PARTNER_NAME })

  await test.step('진입 → 광장으로 간다', async () => {
    await enterAsSeedCharacter(page)
    await expect(roomPanel, '출발 상태 오류: 시작 방이 1번이 아니다').toHaveAttribute(
      'data-room-id',
      START_ROOM_ID,
      { timeout: HANDSHAKE_TIMEOUT },
    )
    await roomPanel
      .getByRole('list', { name: '출구' })
      .getByRole('button', { name: /^밑,/ })
      .click()
    await expect(roomPanel).toHaveAttribute('data-room-id', PLAZA_ROOM_ID, {
      timeout: HANDSHAKE_TIMEOUT,
    })
  })

  await test.step('이야기 상대에 있고, 행의 버튼은 대화뿐이며, 몬스터에는 없다', async () => {
    await expect(partnerRow).toHaveCount(1)
    await expect(partnerRow.getByRole('button')).toHaveText(['대화'])
    // 행이 그려진 뒤이므로 아래의 없음은 방 정보를 기다리는 중이라 통과한 것이 아니다.
    await expect(
      roomPanel.getByRole('list', { name: '몬스터' }).getByText(PARTNER_NAME),
    ).toHaveCount(0)
  })

  await test.step('대화 → 친 것과 같은 명령 줄과 답이 나온다', async () => {
    await expect(replies).toHaveCount(0)
    await partnerRow.getByRole('button', { name: '대화', exact: true }).click()

    await expect(commandTexts).toHaveText(['밑', `${PARTNER_NAME} 대화`])
    await expect(replies).toHaveCount(1, { timeout: HANDSHAKE_TIMEOUT })
    await expect(replies).toContainText(PARTNER_NAME)
  })
})
