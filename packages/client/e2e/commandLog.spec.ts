import { expect, test } from '@playwright/test'

import { enterAsSeedCharacter, HANDSHAKE_TIMEOUT, loginWithDevCookie } from './session'

// 로그에 남는 내 명령 e2e(web-client-command-log 스펙 §3.7) — 친 명령과 버튼으로 한 일이 `>` 줄로 보이고, 친 명령의
// 줄이 서버가 보낸 결과 줄보다 앞에 오는지 본다.
//
// 사전 조건은 transport.spec.ts와 같다(compose 스택이 떠 있음). 다른 스펙과 서버 상태를 나눠 쓰므로 되돌릴 것이 없는
// 명령(말, 소지품)만 쓴다. 로그는 앱을 로드할 때마다 비어 있어 줄 수를 셀 수 있다.
// 단언은 web-first assertion(자동 재시도)으로 기다린다.

test.beforeEach(async ({ page }) => {
  await loginWithDevCookie(page)
})

test('명령 줄: 친 명령은 결과보다 앞에, 버튼으로 한 일은 다시 칠 수 있는 명령으로 남는다', async ({
  page,
}) => {
  const log = page.getByRole('log', { name: '기록' })
  const commandRows = log.locator('li[data-command]')

  await test.step('진입 → 스스로 보낸 명령은 보이지 않는다', async () => {
    await enterAsSeedCharacter(page)
    await expect(log.locator('li[data-event-type="world:room"]').first()).toBeVisible({
      timeout: HANDSHAKE_TIMEOUT,
    })
    await expect(commandRows).toHaveCount(0)
  })

  await test.step('말을 친다 → 친 줄, 결과 줄 순서로 보인다', async () => {
    const text = `명령줄-${Date.now()}`
    await page.getByLabel('명령').fill(`${text} 말`)
    await page.getByRole('button', { name: '보내기' }).click()

    const rows = log.getByRole('listitem').filter({ hasText: text })
    await expect(rows).toHaveCount(2, { timeout: HANDSHAKE_TIMEOUT })
    await expect(rows.nth(0)).toHaveAttribute('data-command', '')
    await expect(rows.nth(0).locator('code')).toHaveText(`${text} 말`)
    await expect(rows.nth(1)).toHaveAttribute('data-event-type', 'chat:said')
  })

  await test.step('소지품 버튼 → `소지품` 명령 줄이 하나 더 남는다', async () => {
    await page.getByRole('button', { name: '소지품', exact: true }).click()

    await expect(commandRows).toHaveCount(2)
    await expect(commandRows.nth(1).locator('code')).toHaveText('소지품')
  })
})
