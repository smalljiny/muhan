import type { Page, WebSocketRoute } from '@playwright/test'
import { PROTOCOL_VERSION, type AuthSessionResponse, type ServerEvent } from 'shared/protocol'

// 게임 소켓과 세션 확인을 가짜 서버로 바꾸는 e2e 준비. compose 스택과 dev 로그인 없이 게임에 들어간다.

/**
 * 게임 소켓에 붙어 `system:hello`와 events를 차례로 보내는 가짜 서버. frames에는 클라이언트가 보낸 프레임 가운데
 * keep이 고른 것만 담고, send는 나중에 이벤트를 더 보내며, close는 붙어 있는 소켓을
 * 끊고, opened는 지금까지 붙은 소켓의 수다. 로그인 여부를 물으면 로그인했다고 답한다.
 */
export async function serveGame(
  page: Page,
  events: readonly ServerEvent[],
  keep: (frame: { readonly type: string }) => boolean = () => true,
) {
  const frames: unknown[] = []
  // StrictMode가 소켓을 두 번 만들어, 마지막 것이 쓰이는 소켓이다.
  const sockets: WebSocketRoute[] = []
  const hello: ServerEvent = { type: 'system:hello', protocolVersion: PROTOCOL_VERSION }
  const session: AuthSessionResponse = { authenticated: true, login: { kind: 'dev' } }
  await page.route('**/auth/session', (route) => route.fulfill({ json: session }))
  await page.routeWebSocket('**/game', (socket) => {
    sockets.push(socket)
    socket.onMessage((data) => {
      const frame = JSON.parse(String(data)) as { type: string }
      if (keep(frame)) frames.push(frame)
    })
    for (const event of [hello, ...events]) socket.send(JSON.stringify(event))
  })
  const send = (event: ServerEvent) => sockets.at(-1)?.send(JSON.stringify(event))
  const close = () => sockets.at(-1)?.close()
  return { frames: frames as readonly unknown[], send, close, opened: () => sockets.length }
}
