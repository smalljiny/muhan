import { expect, test } from '@playwright/test'

import { enterAsSeedCharacter, HANDSHAKE_TIMEOUT, loginWithDevCookie } from './session'
import { COMPOSE_TIMEOUT_MS, READY_TIMEOUT_MS, resetStack } from './stackReset'

// 몬스터 공격 왕복 e2e(G4) — 시작 방(1번)에서 64번 쓰레기장까지 출구 버튼으로 걸어가 `생쥐` 행의 `공격`을 누르고,
// 클릭 뒤 로그에 새로 그려진 combat:attacked 행의 data-target-instance-id가 그 행의 data-instance-id와
// 같은지 단언한다. 진입 직후 스탯 패널에 체력이 보이는지도 함께 확인한다(character:stats 진입 송신).
// 진입 직후 소지품 패널이 빈 상태 문구를 보이는지도 확인한다(inventory:snapshot{entry} 진입 송신, 시드 캐릭터는 아이템 없음).
// 마지막에는 공격이 맞은 줄에 대상의 체력 막대가 보이는지 확인한다.
//
// 사전 조건: 호스트에 docker CLI가 있어야 한다. 이 스펙은 compose 스택(server+mongo, mongo 익명 볼륨 포함)을
// **매 시도 재생성**한다(`stackReset.ts`) — 생쥐는 처치되면 100틱 뒤에야 돌아오고 시드 캐릭터는 마지막 위치에
// 저장되므로, 같은 스택을 재사용하면 출발 상태가 결정적이지 않다. dev compose 스택의 DB는 이때 초기화된다
// (compose mongo는 원래 익명 볼륨이라 `down`마다 사라지는 데이터다).
// 초기화는 test.beforeAll에 둔다 — Playwright는 실패한 테스트를 재시도할 때 워커를 새로 띄워 beforeAll을 다시
// 실행하므로 최초·반복·재시도 모두 같은 출발 상태에서 돈다.
//
// 경로 통과 가능성(닫힌 문·시간 게이트)과 대상 몬스터 게이트 비트는 서버 단위 테스트
// `packages/server/src/world/e2eAttackRoute.test.ts`가 같은 월드 데이터로 먼저 고정한다. ROUTE는 그 파일과 같다.
//
// 단언은 web-first assertion(자동 재시도)으로 대기한다 — 고정 sleep 금지. combat:round는 타이머 의존이라
// instanceId 단언에는 쓰지 않는다. 체력 막대 단계만 반격이 맞은 라운드 줄의 막대도 인정한다.

const STEP_TIMEOUT = 10_000
/** 막대가 보일 때까지 다시 공격하는 상한. 공격은 사이에 기다려야 하고 빗나갈 수 있다. */
const HEALTH_BAR_TIMEOUT = 30_000
/** 이동과 공격에 HEALTH_BAR_TIMEOUT을 더해도 남는 테스트 전체 상한. */
const FLOW_TIMEOUT = 90_000
/** 스택 초기화 훅 상한 — 두 대기 예산의 합에 여유를 더해, 예산 초과 시 stackReset의 오류 문구가 먼저 보이게 한다. */
const STACK_RESET_TIMEOUT = COMPOSE_TIMEOUT_MS + READY_TIMEOUT_MS + 30_000

const START_ROOM_ID = '1'
const TARGET_ROOM_ID = '64'
const TARGET_CREATURE_NAME = '생쥐'
/** 1번 방 → 64번 방 출구 순서. 서버 가드 테스트(e2eAttackRoute.test.ts)의 ROUTE와 같다. */
const ROUTE = ['밑', '나가는길', '북', '동', '동', '동'] as const

test.beforeAll(async () => {
  test.setTimeout(STACK_RESET_TIMEOUT)
  await resetStack()
})

test.beforeEach(async ({ page }) => {
  await loginWithDevCookie(page)
})

test('몬스터 공격 왕복: 64번 방 생쥐 행의 공격이 그 instanceId로 지목된다', async ({ page }) => {
  test.setTimeout(FLOW_TIMEOUT)
  const roomPanel = page.locator('section[aria-label="방"]')
  // 로그에서 combat:attacked 행 — GameLog는 이 타입 행에만 data-target-instance-id를 단다.
  const attackedRows = page
    .getByRole('log', { name: '기록' })
    .locator('li[data-target-instance-id]')

  await test.step('접속 → 캐릭터 선택 → ready', async () => {
    await enterAsSeedCharacter(page)
  })

  await test.step('스탯 영역에 체력이 보인다', async () => {
    // 진입 뷰가 character:stats를 보내므로 첫 스냅샷을 받으면 대기 문구 대신 체력 행이 그려진다.
    await expect(page.getByRole('region', { name: '스탯' })).toContainText('체력', {
      timeout: HANDSHAKE_TIMEOUT,
    })
  })

  await test.step('소지품 영역이 보인다', async () => {
    // 진입 뷰가 inventory:snapshot{entry}를 보내므로 대기 문구 대신 두 구역의 빈 상태 문구가 그려진다.
    // 시드 캐릭터 dev-char-1은 아이템이 없다. 줍기 경로는 처치 드롭이 확률적이라 단위·핸들러 테스트가 덮는다.
    const inventoryRegion = page.getByRole('region', { name: '소지품', exact: true })
    await expect(inventoryRegion).toBeVisible({ timeout: HANDSHAKE_TIMEOUT })
    await expect(inventoryRegion).toContainText('걸치고 있는 것이 없습니다.', {
      timeout: HANDSHAKE_TIMEOUT,
    })
    await expect(inventoryRegion).toContainText('없음.', { timeout: HANDSHAKE_TIMEOUT })
  })

  await test.step('출발 상태 확인 — 시작 방이 1번이다', async () => {
    // 1번이 아니면 스택 초기화가 시드 위치를 되돌리지 못한 것이다 — 이동 실패와 구분되게 여기서 끊는다.
    await expect(roomPanel, '출발 상태 오류: 시작 방이 1번이 아니다').toHaveAttribute(
      'data-room-id',
      START_ROOM_ID,
      { timeout: HANDSHAKE_TIMEOUT },
    )
  })

  await test.step('출구 버튼으로 64번 방까지 이동', async () => {
    const exits = roomPanel.getByRole('list', { name: '출구' })
    for (const exitName of ROUTE) {
      const before = await roomPanel.getAttribute('data-room-id')
      await exits.getByRole('button', { name: new RegExp(`^${exitName},`) }).click()
      await expect(roomPanel, `출구 '${exitName}' 뒤 방이 바뀌지 않았다`).not.toHaveAttribute(
        'data-room-id',
        before ?? '',
        { timeout: STEP_TIMEOUT },
      )
    }
    await expect(roomPanel).toHaveAttribute('data-room-id', TARGET_ROOM_ID)
  })

  const mouseRow = roomPanel
    .getByRole('list', { name: '몬스터' })
    .getByRole('listitem')
    .filter({ hasText: TARGET_CREATURE_NAME })
    .first()

  await test.step('생쥐 행 공격 → 새 combat:attacked가 그 행의 instanceId를 지목', async () => {
    const instanceId = await mouseRow.getAttribute('data-instance-id')
    // getAttribute는 string | null이라 toBeTruthy로는 타입이 좁혀지지 않는다 — 명시적으로 끊어 좁힌다.
    if (!instanceId) throw new Error('생쥐 행에 data-instance-id가 없다')

    const before = await attackedRows.count()
    // 새 스택에서 출발하므로 클릭 전 공격 기록은 없다 — 이 가정이 깨지면 nth(before) 인덱스도 믿을 수 없다.
    expect(before, '출발 상태 오류: 클릭 전에 combat:attacked가 있다').toBe(0)
    await mouseRow.getByRole('button', { name: '공격' }).click()

    // 클릭이 만든 첫 combat:attacked는 클릭 전 마지막 행 다음(nth(before))이다. 이후 행이 더 붙어도 무관하다.
    // 요약 문장(`당신 → 생쥐 · …`)에는 instanceId가 없어, 로그 행의 data-target-instance-id로
    // 대상을 단언한다 — 같은 이름 몬스터가 여럿이어도 클릭한 행이 지목됐는지 가린다.
    await expect.poll(() => attackedRows.count(), { timeout: STEP_TIMEOUT }).toBeGreaterThan(before)
    await expect(attackedRows.nth(before)).toHaveAttribute('data-target-instance-id', instanceId)
  })

  await test.step('공격이 맞으면 대상의 체력 막대가 보인다', async () => {
    // 내 공격이 맞은 줄이든 반격이 맞은 라운드 줄이든 막대가 하나 보이면 된다.
    const bar = page
      .getByRole('log', { name: '기록' })
      .getByRole('img', { name: /^남은 체력 15칸 중 \d+칸$/ })
    const attack = mouseRow.getByRole('button', { name: '공격' })
    await expect(async () => {
      if ((await bar.count()) === 0 && (await attack.count()) > 0) {
        await attack.click({ timeout: 1000 })
      }
      await expect(bar.first()).toBeVisible({ timeout: 1000 })
    }).toPass({ timeout: HEALTH_BAR_TIMEOUT })
  })
})
