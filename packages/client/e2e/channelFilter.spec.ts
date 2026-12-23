import { expect, test } from '@playwright/test'

import {
  enterAsSeedCharacter,
  HANDSHAKE_TIMEOUT,
  loginWithDevCookie,
  openExtraInputs,
} from './session'

// 채널 표시 필터 e2e(chat-channel-stream-filter 스펙 §3.9) — 실브라우저에서 체크박스 연결과 localStorage 보존을 본다.
// 시드 캐릭터 하나뿐이라 남의 채팅을 숨기는 동작은 App.channelFilter.test.tsx가 맡는다.
//
// 사전 조건은 transport.spec.ts와 같다(compose 스택이 떠 있음). Playwright는 테스트마다 새 브라우저 컨텍스트를
// 만들어 저장소가 빈 채로 시작하므로, 보존 확인은 한 테스트 안에서 앱을 다시 로드해 한다
// (enterAsSeedCharacter가 매번 문서를 새로 로드한다). 다시 로드하면 캐릭터 선택부터 거친다.
// 이전 세션이 유예 중이라 `재접속됨`으로 들어가도 화면 구성은 같다.
// 단언은 web-first assertion(자동 재시도)으로 기다린다 — 고정 sleep 금지.

const CHANNEL_LABELS = [
  '말',
  '표현',
  '감정표현',
  '외침',
  '이야기',
  '그룹말',
  '패거리말',
  '사랑말',
  '잡담',
  '환호',
  '공지',
]

test.beforeEach(async ({ page }) => {
  await loginWithDevCookie(page)
})

test('채널 표시: 말을 꺼도 본인 발화는 보이고, 끈 상태와 켠 상태가 새로고침 뒤에도 남는다', async ({
  page,
}) => {
  const group = page.getByRole('group', { name: '채널 표시' })
  const sayCheckbox = group.getByRole('checkbox', { name: '말', exact: true })
  // 명령 줄에도 같은 글이 있어 이벤트 줄로 좁힌다.
  const eventRows = page.getByRole('log', { name: '기록' }).locator('li[data-event-type]')
  // 진입 때 오는 방 정보의 방 띠 — 채널이 없는 게임 줄이다.
  const roomRow = page
    .getByRole('log', { name: '기록' })
    .locator('li[data-event-type="world:room"]')

  await test.step('진입 → 체크박스 11개가 모두 체크로 보인다', async () => {
    await enterAsSeedCharacter(page)
    await openExtraInputs(page)
    await expect(group).toBeVisible()
    await expect(group.getByRole('checkbox')).toHaveCount(CHANNEL_LABELS.length)
    for (const label of CHANNEL_LABELS) {
      await expect(group.getByRole('checkbox', { name: label, exact: true })).toBeChecked()
    }
  })

  await test.step('말 해제 → 본인 발화와 게임 줄은 그대로 보인다', async () => {
    await sayCheckbox.uncheck()
    // `안녕`처럼 동사 표에 있는 한 단어에는 `말` 버튼이 없어 두 단어로 쓴다.
    const text = `채널 표시-${Date.now()}`
    await page.getByRole('textbox', { name: '명령' }).fill(text)
    await page
      .getByRole('group', { name: '이어 쓸 말' })
      .getByRole('button', { name: '말', exact: true })
      .click()

    const ownRow = eventRows.filter({ hasText: text })
    await expect(ownRow).toHaveCount(1, { timeout: HANDSHAKE_TIMEOUT })
    await expect(ownRow).toHaveText(new RegExp(`^말 \\S+: ${text}$`))
    await expect(roomRow.first()).toBeVisible()
  })

  await test.step('새로고침 → 말 해제가 복원된다', async () => {
    await enterAsSeedCharacter(page)
    await openExtraInputs(page)
    await expect(sayCheckbox).not.toBeChecked()
    await expect(group.getByRole('checkbox', { checked: true })).toHaveCount(
      CHANNEL_LABELS.length - 1,
    )
  })

  await test.step('말 다시 체크 → 새로고침 뒤에도 체크다', async () => {
    await sayCheckbox.check()
    await enterAsSeedCharacter(page)
    await openExtraInputs(page)
    await expect(group.getByRole('checkbox', { checked: true })).toHaveCount(CHANNEL_LABELS.length)
  })
})
