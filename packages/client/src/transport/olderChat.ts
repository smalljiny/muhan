// 밀려난 대화 — 이벤트 로그의 상한에 밀려난 사람의 말을 따로 두는 순수 함수(chat-log-retention 스펙 §3.1).
// transport는 components를 가져다 쓰지 않아 판정을 여기 둔다. 채널 표(components/streamChannel.ts)와 어긋나면
// olderChat.test.ts가 실패한다.
import type { ServerEvent } from 'shared/protocol'

import { appendBounded } from './appendBounded.js'

/** 스냅샷 olderChat이 유지하는 최근 건수 상한. */
export const OLDER_CHAT_LIMIT = 100

// 사람이 한 말의 타입. 전 서버 공지(chat:notice)는 사람의 말이 아니고 자주 와서 대화를 밀어내므로 뺀다.
const PERSON_CHAT_TYPES: ReadonlySet<ServerEvent['type']> = new Set<ServerEvent['type']>([
  'chat:said',
  'chat:yellEchoed',
  'chat:tellSent',
  'chat:told',
  'chat:acted',
  'group:said',
  'family:said',
  'marriage:said',
])

/** 사람의 말인 이벤트 타입인지 본다. chat:said는 모든 채널이 사람의 말이라 타입만으로 정해진다. */
export function isPersonChatType(type: ServerEvent['type']): boolean {
  return PERSON_CHAT_TYPES.has(type)
}

/**
 * 로그에서 빠진 항목(없으면 undefined)이 사람의 말이면 끝에 붙이고 최근 OLDER_CHAT_LIMIT건만 둔다.
 * 붙일 것이 없으면 같은 참조를 돌려줘 화면을 다시 계산하지 않게 한다.
 * 항목은 LoggedEvent다. wsClient가 이 파일을 쓰므로 타입을 가져오면 순환이 되어 event만 요구한다.
 */
export function nextOlderChat<T extends { readonly event: ServerEvent }>(
  olderChat: readonly T[],
  dropped: T | undefined,
): readonly T[] {
  if (dropped === undefined || !isPersonChatType(dropped.event.type)) return olderChat
  return appendBounded(olderChat, dropped, OLDER_CHAT_LIMIT)
}
