// App 테스트 공용 소켓 하네스 — fake 소켓, 수신 이벤트 발생, 세션 단계(selecting·entered·resumed) 구동 헬퍼.
// App.test.tsx와 App.panels.test.tsx가 공유한다(커버리지 대상에서 제외되는 *.testutil.ts).
// WsClient 단위 테스트용 FakeSocket(wsHarness.testutil.ts)과 달리, App에 socketFactory로 주입하고
// 상태 변경을 React act로 감싸 렌더까지 흘려보낸다.
import { act, screen, within } from '@testing-library/react'
import { PROTOCOL_VERSION } from 'shared'
import { beforeEach, vi, type Mock } from 'vitest'

import { saveFirstStepsDismissed } from '../components/firstStepsStorage'
import { FIRST_TIME_TIPS_SEEN } from '../components/firstTimeTipsStorage'
import type { SocketLike } from '../transport/wsClient'

// 안내가 로그의 줄 수와 버튼을 바꾸지 않게, 이 파일을 쓰는 테스트는 처음 들어온 사람의 안내를 닫고 처음 생긴 일의 안내를
// 모두 본 상태로 시작한다.
beforeEach(() => {
  saveFirstStepsDismissed(localStorage)
  localStorage.setItem(FIRST_TIME_TIPS_SEEN.name, FIRST_TIME_TIPS_SEEN.value)
})

export function makeFakeSocket(): SocketLike {
  return {
    readyState: 1,
    send: vi.fn(),
    close: vi.fn(),
    onopen: null,
    onclose: null,
    onmessage: null,
    onerror: null,
  }
}

// 단일 ServerEvent를 소켓 onmessage로 발생시킨다. WsClient는 수신 프레임을 문자열로 기대한다.
export function emit(socket: SocketLike, event: unknown): void {
  act(() => socket.onmessage?.(new MessageEvent('message', { data: JSON.stringify(event) })))
}

const CHARACTER = { characterId: 'c1', name: '용사', class: 1, race: 1, level: 5 }

// 소켓을 open→hello→characterList→prompt(selectCharacter)까지 몰아 phase='selecting'에 도달시킨다.
export function driveToSelecting(socket: SocketLike): void {
  act(() => socket.onopen?.(new Event('open')))
  emit(socket, { type: 'system:hello', protocolVersion: PROTOCOL_VERSION })
  emit(socket, { type: 'session:characterList', characters: [CHARACTER] })
  emit(socket, {
    type: 'session:prompt',
    promptId: 'session:select-character',
    kind: 'selectCharacter',
    options: [{ value: 'create', label: '새 캐릭터 생성' }],
  })
}

// selecting을 지나 session:entered까지 몰아 phase='entered'(기존 셸)에 도달시킨다.
export function driveToEntered(socket: SocketLike): void {
  driveToSelecting(socket)
  emit(socket, { type: 'session:entered', characterId: 'c1' })
}

// open→hello→session:resumed까지 몰아 phase='resumed'(재접속 경로)에 도달시킨다.
export function driveToResumed(socket: SocketLike): void {
  act(() => socket.onopen?.(new Event('open')))
  emit(socket, { type: 'system:hello', protocolVersion: PROTOCOL_VERSION })
  emit(socket, { type: 'session:resumed', characterId: 'c1' })
}

// 송신 기록에서 type이 같은 프레임만 파싱해 돌려준다(App 소지품 버튼 테스트 공용).
export function sentFramesOfType(send: Mock<(data: string) => void>, type: string): unknown[] {
  return send.mock.calls
    .map((call) => JSON.parse(String(call[0])) as { type?: unknown })
    .filter((frame) => frame.type === type)
}

// 소지품 패널의 소지품 목록 — 같은 이름 '소지품'인 추천 버튼·구역 제목과 구분되게 region 역할로 한정한다.
export function carriedList(): HTMLElement {
  const region = screen.getByRole('region', { name: '소지품' })
  return within(region).getByRole('list', { name: '소지품' })
}

// 소지품 목록에서 이름을 포함한 첫 행.
export function carriedRow(name: string): HTMLElement {
  const row = within(carriedList())
    .getAllByRole('listitem')
    .find((li) => li.textContent?.includes(name) === true)
  if (row === undefined) throw new Error(`소지품 행이 없다: ${name}`)
  return row
}
