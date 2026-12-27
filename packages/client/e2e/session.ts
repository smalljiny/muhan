import { expect, type Page } from '@playwright/test'

// e2e 공용 진입 — dev 로그인 쿠키 심기와 시드 캐릭터 선택 → ready 도달. attack·itemUse 스펙이 함께 쓴다.
//
// 쿠키를 먼저 심고 앱을 로드해야 WS upgrade가 인증된다(transport.spec.ts와 같은 순서). 단언은 web-first
// assertion(자동 재시도)으로 기다린다.

/** 핸드셰이크(접속·인증·캐릭터 목록·진입) 대기 상한. */
export const HANDSHAKE_TIMEOUT = 15_000

/** dev 로그인으로 `__session` 쿠키를 심는다 — test.beforeEach에서 부른다. */
export async function loginWithDevCookie(page: Page): Promise<void> {
  const response = await page.goto('/dev/login')
  expect(response?.ok()).toBe(true)
}

/** 하나뿐인 캐릭터로 들어간다. 여럿이면 어느 것인지 모르므로 실패한다. */
export async function selectOnlyCharacter(page: Page): Promise<void> {
  const enterButton = page
    .getByRole('list', { name: '캐릭터 목록' })
    .getByRole('button', { name: / Lv\.\d/ })
  await expect(enterButton).toBeVisible({ timeout: HANDSHAKE_TIMEOUT })
  await enterButton.click()
}

/** 앱을 로드해 시드 캐릭터를 선택하고 연결 상태가 ready가 될 때까지 기다린다. */
export async function enterAsSeedCharacter(page: Page): Promise<void> {
  await page.goto('/')
  await selectOnlyCharacter(page)
  await expect(page.locator('[aria-label="연결 상태"]')).toHaveAttribute('data-status', 'ready', {
    timeout: HANDSHAKE_TIMEOUT,
  })
}

/** 접힌 `추가 입력`을 연다 — 채널 표시가 그 안에 있다. 앱을 새로 로드하면 다시 접힌다. */
export async function openExtraInputs(page: Page): Promise<void> {
  await page.getByText('추가 입력', { exact: true }).click()
}
