import type { ServerEvent } from 'shared'
import type { SessionBinding, TerminateCallback } from './sessionRegistry.js'

/**
 * 끝의 서버 주도 종결 신호 판정(account-environment-commands D2).
 *
 * dispatch 결과 이벤트에 `session:farewell`이 있으면 `terminate(binding, 'quit')`를 1회 부르고 true를 돌려준다.
 * `gameFrame.ts`는 결과 이벤트를 모두 송신한 **뒤** 이 함수를 부른다 — ws는 대기 프레임을 보낸 뒤 close 프레임을 보내므로
 * farewell이 close보다 먼저 도착한다. `terminate`는 `resolveDisconnect`이고, `quit` 종결은 link-dead grace를
 * 거치지 않는다(D3 — 서버 주도 종결이 소켓 close 판정보다 먼저라 close는 identity 불일치로 no-op).
 *
 * 바인딩 신원 가드(`gameFrame.ts`의 `isCurrentBinding` — 현재 live 바인딩의 연결이 이 ctx일 때만 dispatch)를 통과한
 * binding으로만 부른다(스펙 §3.9 위험). 밀려난 소켓의 `session:quit`은 가드에서 무시되어 새 세션을 끝내지 못한다.
 */
export function endSessionOnFarewell(
  events: readonly ServerEvent[],
  binding: SessionBinding,
  terminate: TerminateCallback,
): boolean {
  if (!events.some((event) => event.type === 'session:farewell')) return false
  terminate(binding, 'quit')
  return true
}
