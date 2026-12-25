import { expect, test, type Page } from '@playwright/test'

import { enterAsSeedCharacter, HANDSHAKE_TIMEOUT, loginWithDevCookie } from './session'
import { COMPOSE_TIMEOUT_MS, READY_TIMEOUT_MS, resetStack, runCompose } from './stackReset'

// 패거리가입 대화 e2e(family-guild-membership 스펙 §3.11) — 입력란의 대화 단계가 실서버 이벤트로 열리고
// 두목이 접속 중이 아니면 이름 줄에서 끝나는지 본다. 시드 캐릭터 하나로는 두목을 접속시킬 수 없어 실제 가입은
// 서버 실소켓 통합 테스트(familyLiveWorld.integration.test.ts)가 맡는다.
//
// 사전 조건은 itemUse.spec.ts와 같다 — 호스트 docker CLI, compose 스택을 매 시도 재생성(stackReset.ts). 재생성 뒤
// mongo에 패거리 문서를 직접 넣는다. 서버는 패거리 명령마다 표를 새로 읽으므로 재시작이 필요 없다.
// 단언은 web-first assertion(자동 재시도)으로 기다린다.

const STACK_RESET_TIMEOUT = COMPOSE_TIMEOUT_MS + READY_TIMEOUT_MS + 60_000
const SEED_TIMEOUT_MS = 30_000
/** docker-compose.yml server 환경의 MONGODB_DB_NAME. */
const DB_NAME = 'muhan_db_dev'

/** 두목이 접속하지 않은 패거리 하나 — 고정 상수라 외부 입력 보간이 없다. */
const SEED_FAMILY_SCRIPT = `db.families.insertOne({
  _id: 1,
  name: '낭인',
  bossName: '부재두목',
  subsidyUnits: 1,
  dissolved: false,
  createdAt: new Date(),
  updatedAt: new Date(),
})`

test.beforeAll(async () => {
  test.setTimeout(STACK_RESET_TIMEOUT)
  await resetStack()
  runCompose(
    ['exec', '-T', 'mongo', 'mongosh', DB_NAME, '--quiet', '--eval', SEED_FAMILY_SCRIPT],
    SEED_TIMEOUT_MS,
  )
})

test.beforeEach(async ({ page }) => {
  await loginWithDevCookie(page)
})

test('패거리가입: 목록과 질문이 보이고, 두목이 없으면 이름 줄에서 끝난다', async ({ page }) => {
  const commandInput = page.getByLabel('명령')
  const log = page.getByRole('log', { name: '기록' })

  await test.step('접속 → 캐릭터 선택 → ready', async () => {
    await enterAsSeedCharacter(page)
  })

  await test.step('모든패거리 → 심은 패거리와 두목이 목록에 보인다', async () => {
    await submitLine(page, '모든패거리')
    const listing = log.locator('li[data-event-type="family:listing"]')
    await expect(listing.getByRole('listitem')).toHaveText(['낭인 두목 부재두목'], {
      timeout: HANDSHAKE_TIMEOUT,
    })
    await expect(listing.getByRole('heading')).toHaveText('모든 패거리')
    await expect(listing).toContainText('1개')
  })

  await test.step('패거리가입 → 목록과 질문이 보이고 입력란이 이름을 기다린다', async () => {
    await submitLine(page, '패거리가입')
    const composing = log.locator('li[data-event-type="family:composing"]')
    await expect(composing.getByRole('listitem')).toHaveText(['낭인 두목 부재두목'], {
      timeout: HANDSHAKE_TIMEOUT,
    })
    await expect(composing).toContainText('당신은 어떤 패거리에 가입을 원하십니까?')
    await expect(commandInput).toHaveAttribute('placeholder', /패거리의 이름을 입력해 주십시요\./)
  })

  await test.step('이름 → 두목이 없다는 문구가 보이고 대화가 끝난다', async () => {
    await submitLine(page, '낭인')
    await expect(page.getByRole('alert')).toContainText(
      '패거리의 두목인 부재두목님이 현재 이용중이 아닙니다.',
    )
    await expect(commandInput).toHaveAttribute('placeholder', '')
  })
})

/** 명령 입력란에 한 줄을 넣고 보낸다. */
async function submitLine(page: Page, line: string): Promise<void> {
  await page.getByLabel('명령').fill(line)
  await page.getByRole('button', { name: '보내기' }).click()
}
