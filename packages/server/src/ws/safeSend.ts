import type { FastifyBaseLogger } from 'fastify'
import type { WebSocket } from '@fastify/websocket'
import type { ServerEvent } from 'shared'
import { getConfig } from '../config/env.js'

/**
 * 이벤트를 소켓으로 안전하게 직렬화·전송하는 함수를 만든다(팩토리 클로저 — 로거를 1회 캡처해
 * 호출부 churn을 없앤다). 반환 함수는 3층 경계를 지킨다(소켓은 셸에만 있다).
 *
 * 순서: (1) OPEN 가드 — 닫힌 소켓엔 전송·close 모두 스킵한다. (2) backpressure 가드 — 이번 payload를 미리
 * 직렬화해 그 바이트 수를 bufferedAmount에 더한 값(`bufferedAmount + payloadBytes`)이 상한을 넘으면 느린
 * 소비자로 판정해 1013(Try Again Later)로 close하고 전송하지 않는다. enqueue 직전에 대기 중인 payload 크기까지
 * 회계에 넣는 hard cap이라, 단일 이벤트가 큐를 상한 너머로 밀어넣고도 살아남는 one-message overshoot가 없다.
 * 서버가 상태를 결정해 이벤트를 push하는 구조라 프레임을 드롭·보류하면 상태가 어긋나므로 close가 유일하게 안전한 응답이다. 상한은
 * getConfig()로 호출 시점에 조회해 테스트가 env를 덮어쓸 수 있게 한다(팩토리 생성 시점 캡처 금지). payload는
 * 여기서 한 번만 직렬화해 send에 재사용한다(이중 직렬화 없음). (3) 콜백형 send — 비동기 전송 오류는 콜백으로
 * 받아 로깅하고 codeless close로 잘라낸다(backpressure의 1013과 달리 transport 실패이므로 코드 없이 닫는다,
 * deadline 관례 미러). 콜백형에서 not-OPEN send는 동기 throw 대신 콜백 err로 오지만(OPEN 가드가 이미 선차단),
 * 잔여 동기 throw를 방어하기 위해 try/catch를 defense-in-depth로 유지한다. Story 4-6의 응답 경로가 이 가드를 재사용한다.
 *
 * 돌려주는 값은 소켓에 넘겼는지다 — `send`를 예외 없이 불렀으면 true, (1)·(2)·동기 throw로 버렸으면 false.
 * 도착했다는 뜻은 아니다. 콜백으로 오는 비동기 오류는 이미 true를 돌려준 뒤다.
 */
export function createSafeSend(
  log: FastifyBaseLogger,
): (socket: WebSocket, event: ServerEvent) => boolean {
  return (socket, event) => {
    if (socket.readyState !== socket.OPEN) return false
    const payload = JSON.stringify(event)
    if (socket.bufferedAmount + Buffer.byteLength(payload) > getConfig().WS_MAX_BUFFERED_BYTES) {
      socket.close(1013)
      return false
    }
    try {
      socket.send(payload, (err) => {
        if (err) {
          log.error({ err }, 'ws send failed')
          if (socket.readyState === socket.OPEN) socket.close()
        }
      })
      return true
    } catch {
      // 전송 직전 소켓이 닫힌 경우. 곧 'close'가 발생해 cleanup이 돌므로 버린 것만 알린다.
      return false
    }
  }
}
