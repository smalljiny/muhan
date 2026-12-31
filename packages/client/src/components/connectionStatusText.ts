// 연결 상태의 한국어 문구. 넓은 화면의 글자와 좁은 화면의 아이콘이 함께 쓴다.
import type { ConnectionStatus } from '../transport/wsClient'

export const STATUS_TEXT: Readonly<Record<ConnectionStatus, string>> = {
  disconnected: '끊김',
  connecting: '연결 중',
  connected: '연결 중',
  negotiating: '연결 중',
  ready: '연결됨',
}
