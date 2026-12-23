// 명령 입력란 대기열 순수 상태(command-aliases 스펙 §3.5·D11·D12) — 원본 io.c handle_commands(:771-781)가
// 펼친 줄을 alias_buf에서 하나씩 꺼내 process_cmd로 넘기던 흐름을 옮긴다. 타이머·React는 useCommandQueue가 맡는다.
//
// - 사용자 줄(expanded: false)은 차례가 오면 그때의 줄임말 표로 expandAlias 검사를 받는다.
// - 일치하면 첫 조각을 바로 실행하고 나머지 조각을 expanded: true로 대기열 앞에 넣는다(다른 대기 사용자 줄보다 앞).
// - 펼친 조각은 다시 검사하지 않는다(D11, io.c:777-778) — 자기참조·상호참조 루프가 구조적으로 없다.
// - 조각이 0개인 줄임말은 사용자 줄만 소비하고 실행할 줄이 없다(alias.c:113,126).
import type { AliasEntry } from 'shared/protocol'

import { expandAlias } from './expandAlias.js'

/**
 * 펼친 조각 사이 간격(OQ2 고정 상수). docs/specs/ws-rate-limit.md의 인바운드 기본 리필률(초당 10)과
 * 같은 값이라 긴 줄임말도 버스트 토큰을 소모하지 않는다.
 */
export const ALIAS_SEGMENT_INTERVAL_MS = 100

/**
 * 차례를 기다릴 수 있는 사용자 줄 수. 펼친 조각은 세지 않는다 — 세면 64조각 줄임말 하나가 상한을 채운다.
 * 다음 사용자 줄은 앞 조각이 다 나간 뒤에야 펼쳐지므로 대기열은 이 수 + 63칸을 넘지 않는다.
 */
export const COMMAND_QUEUE_TYPED_MAX = 20

/** 상한을 넘긴 줄을 받지 않을 때 보이는 문구. 원본에 없어 포트가 정했다. */
export const COMMAND_QUEUE_FULL_TEXT = '기다리는 명령이 너무 많습니다. 잠시 후 다시 하세요.'

/** 대기열 한 칸 — 사용자가 친 줄이면 expanded가 false, 줄임말에서 펼친 조각이면 true. */
export interface QueuedLine {
  readonly line: string
  readonly expanded: boolean
}

/** takeNext 결과 — 남은 대기열과 지금 실행할 줄(없으면 null). */
export interface TakeResult {
  readonly queue: readonly QueuedLine[]
  readonly run: string | null
}

/** 기다리는 사용자 줄이 상한에 찼는지 본다. */
export function isTypedQueueFull(queue: readonly QueuedLine[]): boolean {
  return queue.filter((queued) => !queued.expanded).length >= COMMAND_QUEUE_TYPED_MAX
}

/** 사용자 줄을 대기열 끝에 붙인 새 대기열을 돌려준다. */
export function enqueueTyped(queue: readonly QueuedLine[], line: string): readonly QueuedLine[] {
  return [...queue, { line, expanded: false }]
}

/** 대기열 맨 앞 한 칸을 꺼내 실행할 줄을 정한다. 사용자 줄이면 호출 시점의 표로 줄임말 검사를 한다. */
export function takeNext(queue: readonly QueuedLine[], aliases: readonly AliasEntry[]): TakeResult {
  const [head, ...rest] = queue
  if (head === undefined) return { queue: [], run: null }
  if (head.expanded) return { queue: rest, run: head.line }
  const segments = expandAlias(aliases, head.line)
  if (segments === null) return { queue: rest, run: head.line }
  const [first, ...others] = segments
  if (first === undefined) return { queue: rest, run: null }
  const pending = others.map((line) => ({ line, expanded: true }))
  return { queue: [...pending, ...rest], run: first }
}
