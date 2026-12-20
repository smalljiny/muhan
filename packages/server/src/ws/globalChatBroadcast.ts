import type { ServerEvent } from 'shared'
import type { SocialChatDeps } from './chatChannelDeps.js'
import { isolateCall, safeLogError } from './isolate.js'

/** 전역 채널 발화 통지 — `chat:said`의 잡담·환호 갈래. */
export type GlobalChatEvent = Extract<ServerEvent, { type: 'chat:said' }> & {
  readonly channel: 'broadcast' | 'cheer'
}

/** fan-out 의존 — 라이브 접속자 목록·캐릭터 단위 송신기·로거. */
export type GlobalChatBroadcastDeps = Pick<
  SocialChatDeps,
  'liveRegistry' | 'sendToCharacter' | 'logger'
>

/** 채널별 수신 거부 필드(D11) — 잡담은 PNOBRD, 환호는 PNOBR2(command4.c:550·613). */
const REFUSAL_FIELD = { broadcast: 'noBroadcast', cheer: 'noCheer' } as const

/**
 * 전역 채널 fan-out(스펙 §3.4 8, D2·D8).
 *
 * - `liveRegistry.list()`의 라이브 접속자 전원에게 보낸다. 채널의 수신 거부 필드가 true인 캐릭터는 뺀다. 발화자도
 *   필터를 통과하면 받는다(원본 `broadcast`는 발화자를 빼지 않는다).
 * - 화자 이름을 가리지 않는다 — 원본은 이름을 `%s`로 넘겨 투명 가림을 거치지 않는다(c4:550).
 * - link-dead·정리된 소켓은 `sendToCharacter`가 바인딩·소켓 없음으로 건너뛴다.
 * - 수신자 하나의 송신 예외는 로그 1건을 남기고 다음 수신자로 잇는다. 이 함수는 던지지 않는다.
 */
export function broadcastGlobalChat(deps: GlobalChatBroadcastDeps, event: GlobalChatEvent): void {
  const field = REFUSAL_FIELD[event.channel]
  const logError = safeLogError(deps.logger)
  for (const { character } of deps.liveRegistry.list()) {
    if (character[field] === true) continue
    const fields = { characterId: character._id, channel: event.channel }
    isolateCall(logError, fields, '전역 채팅 송신 실패', () =>
      deps.sendToCharacter(character._id, event),
    )
  }
}
