import { expect, test } from '@playwright/test'

import { ownedFromTemplate, seedCarriedObject } from './seedObject'
import { enterAsSeedCharacter, HANDSHAKE_TIMEOUT, loginWithDevCookie } from './session'
import { COMPOSE_TIMEOUT_MS, READY_TIMEOUT_MS, resetStack } from './stackReset'

// 물약 마시기 왕복 e2e(#205 G7·T12.4) — 시드 캐릭터 소지품에 회복 물약을 심고, 소지품 패널의 `마셔` 버튼
// (item:drink, 소지품 뷰 useVerb drink)으로 마셔 로그에 원본 문구가 보이고 소지품에서 빠지는지 단언한다.
//
// 사전 조건은 attack.spec.ts와 같다 — 호스트 docker CLI, compose 스택을 매 시도 재생성(stackReset.ts). 재생성 뒤
// mongo에 소지품 문서를 직접 넣는다(seedObject.ts). 단언은 web-first assertion(자동 재시도)으로 기다린다.

const STEP_TIMEOUT = 10_000
const STACK_RESET_TIMEOUT = COMPOSE_TIMEOUT_MS + READY_TIMEOUT_MS + 60_000

/** 회복단(objects.json 51번) — 회복(SVIGOR, magicpower 1) 물약, 플래그 없음(성향·직업 게이트 없음), 충전 1. */
const POTION_OBJNUM = 51
const POTION_NAME = '회복단'
const SEED_CHARACTER_ID = 'dev-char-1'

test.beforeAll(async () => {
  test.setTimeout(STACK_RESET_TIMEOUT)
  await resetStack()
  seedCarriedObject(ownedFromTemplate(POTION_OBJNUM, 'e2e-potion-1', SEED_CHARACTER_ID))
})

test.beforeEach(async ({ page }) => {
  await loginWithDevCookie(page)
})

test('물약 마시기: 소지품 패널 마셔 버튼으로 마시면 소비 문구가 보이고 소지품에서 빠진다', async ({
  page,
}) => {
  const inventoryRegion = page.getByRole('region', { name: '소지품', exact: true })
  const carriedList = inventoryRegion.getByRole('list', { name: '소지품' })
  const potionRow = carriedList.getByRole('listitem').filter({ hasText: POTION_NAME })
  const eventLog = page.getByRole('list', { name: '이벤트 로그' })
  const combatLog = page.getByRole('log', { name: '전투 로그' })

  await test.step('접속 → 캐릭터 선택 → ready', async () => {
    await enterAsSeedCharacter(page)
  })

  await test.step('소지품에 시드 물약이 보인다', async () => {
    await expect(potionRow).toHaveCount(1, { timeout: HANDSHAKE_TIMEOUT })
  })

  await test.step('마셔 버튼 → 효과 문구·소비 문구, 소지품에서 빠짐', async () => {
    await potionRow.getByRole('button', { name: '마셔' }).click()

    // 회복 물약 자기 대상 효과 문구(magic2.c:96, notice item) — magic:cast라 전투 로그에 그린다.
    await expect(combatLog).toContainText('당신의 체력이 향상되었습니다.', {
      timeout: STEP_TIMEOUT,
    })
    // 소비 문구(magic1.c:651, item:consumed drink) — 이벤트 로그.
    await expect(eventLog).toContainText(`당신은 ${POTION_NAME}을(를) 먹었습니다.`, {
      timeout: STEP_TIMEOUT,
    })
    // 충전 1 → 0이라 파괴되어 inventory:removed가 소지품에서 뺀다.
    await expect(inventoryRegion).not.toContainText(POTION_NAME, { timeout: STEP_TIMEOUT })
  })
})
