/** 브라우저 WebSocket과 호환되는 최소 인터페이스 — 테스트가 fake를 주입할 수 있게 한다. */
export interface SocketLike {
  /** WebSocket readyState — 0 CONNECTING, 1 OPEN, 2 CLOSING, 3 CLOSED. */
  readonly readyState: number
  send(data: string): void
  close(): void
  onopen: ((ev: Event) => void) | null
  onclose: ((ev: CloseEvent) => void) | null
  onmessage: ((ev: MessageEvent) => void) | null
  onerror: ((ev: Event) => void) | null
}

export type SocketFactory = (url: string) => SocketLike
