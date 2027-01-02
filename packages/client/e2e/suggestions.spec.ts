import { expect, test, type Page } from '@playwright/test'

import { enterAsSeedCharacter, HANDSHAKE_TIMEOUT, loginWithDevCookie } from './session'
import { COMPOSE_TIMEOUT_MS, READY_TIMEOUT_MS, resetStack } from './stackReset'

// 추천 버튼 e2e(web-client-suggestions 스펙 §3.5) — 방의 대상 이름을 눌러 동작까지 이어 가고, 좁은 화면에서 버튼 줄이
// 한 줄인지 본다. 어떤 추천이 나오는지와 초점의 나머지 경우는 단위 테스트가 본다.
//
// 대상은 시작 방(1번)에서 `밑`으로 한 번 가면 있는 광장(1001번)의 `계석치무`다. 죽지 않고(MUNKIL) 돌아다니지 않으며
// 방에 하나뿐인 몬스터다(data/world/rooms/r01001.json). 시작 방에는 아무도 없다. 시드 캐릭터는 마지막 위치에
// 저장되므로 attack.spec.ts처럼 compose 스택을 매 시도 재생성해 1번 방에서 출발한다.
// 재생성은 파일마다 한 번이라, 둘째 테스트는 앞의 테스트가 옮겨 둔 광장에서 시작할 수 있다.
// 단언은 web-first assertion(자동 재시도)으로 기다린다.

const STACK_RESET_TIMEOUT = COMPOSE_TIMEOUT_MS + READY_TIMEOUT_MS + 30_000
const START_ROOM_ID = '1'
const TARGET_ROOM_ID = '1001'
const TARGET_NAME = '계석치무'
const PHONE = { width: 390, height: 844 }

const roomPanelOf = (page: Page) => page.locator('section[aria-label="방"]')

/** 시작 방에서 광장으로 간다. 좁은 화면에서는 출구 목록이 방 패널 밖에 있고 버튼의 이름이 방향뿐이다. */
async function goDownToPlaza(page: Page): Promise<void> {
  await page
    .getByRole('list', { name: '출구', exact: true })
    .getByRole('button', { name: /^밑(,|$)/ })
    .click()
  await expect(roomPanelOf(page)).toHaveAttribute('data-room-id', TARGET_ROOM_ID, {
    timeout: HANDSHAKE_TIMEOUT,
  })
}

test.beforeAll(async () => {
  test.setTimeout(STACK_RESET_TIMEOUT)
  await resetStack()
})

test.beforeEach(async ({ page }) => {
  await loginWithDevCookie(page)
})

test('추천 버튼: 방의 대상 이름 → 봐 → 친 것과 같은 명령 줄과 결과 줄이 보인다', async ({
  page,
}) => {
  const input = page.getByRole('textbox', { name: '명령' })
  const bar = page.getByRole('group', { name: '이어 쓸 말' })
  const log = page.getByRole('log', { name: '기록' })
  const commandTexts = log.locator('li[data-command] code')

  await test.step('진입 → 광장으로 간다', async () => {
    await enterAsSeedCharacter(page)
    await expect(roomPanelOf(page), '출발 상태 오류: 시작 방이 1번이 아니다').toHaveAttribute(
      'data-room-id',
      START_ROOM_ID,
      { timeout: HANDSHAKE_TIMEOUT },
    )
    await goDownToPlaza(page)
    await expect(commandTexts).toHaveText(['밑'])
  })

  await test.step('이름 → 입력줄이 채워지고 초점이 간다', async () => {
    await bar.getByRole('button', { name: TARGET_NAME, exact: true }).click()

    await expect(input).toHaveValue(`${TARGET_NAME} `)
    await expect(input).toBeFocused()
    await expect(commandTexts).toHaveText(['밑'])
  })

  await test.step('봐 → 명령 줄과 결과 줄이 보이고 입력줄이 빈다', async () => {
    await bar.getByRole('button', { name: '봐', exact: true }).click()

    await expect(input).toHaveValue('')
    await expect(commandTexts).toHaveText(['밑', `${TARGET_NAME} 봐`])
    await expect(log.locator('li[data-event-type="info:result"]')).toContainText(
      `당신은 ${TARGET_NAME}를 봅니다.`,
      { timeout: HANDSHAKE_TIMEOUT },
    )
  })
})

test('좁은 화면: 추천이 바뀌거나 넘쳐도 버튼 줄의 높이는 버튼 하나의 높이다', async ({ page }) => {
  await page.setViewportSize(PHONE)
  await enterAsSeedCharacter(page)
  // 시작 방에는 대상이 없어 빈 입력줄의 줄이 넘치지 않는다. 앞의 테스트가 돌았으면 이미 광장에 있고, 이 테스트만 돌거나
  // 재시도하면 시작 방에 있다.
  const roomPanel = roomPanelOf(page)
  await expect(roomPanel).toHaveAttribute(
    'data-room-id',
    new RegExp(`^(${START_ROOM_ID}|${TARGET_ROOM_ID})$`),
    { timeout: HANDSHAKE_TIMEOUT },
  )
  if ((await roomPanel.getAttribute('data-room-id')) === START_ROOM_ID) await goDownToPlaza(page)
  const input = page.getByRole('textbox', { name: '명령' })
  const bar = page.getByRole('group', { name: '이어 쓸 말' })
  const flee = bar.getByRole('button', { name: '도망', exact: true })

  for (const [text, shown, overflows] of [
    ['', '봐', true],
    ['도망수치', '50 설정', true],
    // 안내가 붙는다. 390px에 거의 꼭 맞아 넘치는지는 보지 않는다.
    ['이 문장은 어디로 갈까요', '잡담', false],
  ] as const) {
    await test.step(text === '' ? '빈 입력줄' : text, async () => {
      await input.fill(text)
      await expect(bar.getByRole('button', { name: shown, exact: true })).toBeVisible()

      const [barBox, buttonBox] = [await bar.boundingBox(), await flee.boundingBox()]
      expect(buttonBox?.height).toBeGreaterThanOrEqual(44)
      // 브라우저나 글꼴에 따라 소수점이 어긋나 1px까지 허용한다. 상자가 없으면 NaN이라 실패한다.
      const gap = Math.abs((barBox?.height ?? NaN) - (buttonBox?.height ?? NaN))
      expect(gap).toBeLessThanOrEqual(1)
      if (overflows) {
        expect(await bar.evaluate((it) => it.scrollWidth - it.clientWidth)).toBeGreaterThan(0)
      }
    })
  }
})
