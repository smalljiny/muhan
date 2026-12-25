// 명령 입력 줄 해석 결과 — 동사 핸들러가 공유하는 union(스펙 §3.2).

import type { ClientCommand } from 'shared/protocol'

/**
 * - command: 와이어 명령으로 보낸다(clientCommandSchema를 통과하는 값만 만든다).
 * - reject: 원본 안내 문구를 보이고 송신하지 않는다.
 * - passthrough: 기존 echo 경로로 원문을 보낸다.
 */
export type CommandLineInterpretation =
  | { kind: 'command'; command: ClientCommand }
  | { kind: 'reject'; message: string }
  | { kind: 'passthrough' }

/** 원문 거부 결과. */
export function reject(message: string): CommandLineInterpretation {
  return { kind: 'reject', message }
}

/** 와이어 명령 결과. */
export function command(cmd: ClientCommand): CommandLineInterpretation {
  return { kind: 'command', command: cmd }
}
