// 메모의 입력란 해석(offline-memo-notes 스펙 §3.6, D5·D17). 원본은 `memo`(command12.c:84-149)다.
// - 받는 사람은 토크나이저의 첫 인자다. 서수는 버린다. ASCII가 소문자로 바뀌어 있으므로 대문자화는 서버가 한다.
// - 본문은 대소문자를 지켜야 해서 소문자로 바뀐 parsed 대신 동사 앞 원문에서 읽는다.
// - 로컬 거부는 인자 부족(W1)과 빈 받는 사람 둘이다. 길이·빈 본문은 서버가 원본 순서대로 판정하므로
//   본문이 비어도 보낸다.

import {
  containsForbiddenNameChars,
  MEMO_LINE_MAX_BYTES,
  MEMO_RECIPIENT_MAX,
  MEMO_TEXT,
  normalizeChatText,
  truncateLegacyBytes,
} from 'shared/protocol'

import type { ParsedCommandLine } from './tokenizeCommandLine.js'
import { command, reject, type CommandLineInterpretation } from './types.js'

/**
 * 이름 금지 문자를 지우고 UTF-16 길이 상한 안에서 코드 포인트 단위로 자른다.
 * interpretMailCommand의 toRecipient와 같은 규칙이다 — 한쪽을 바꾸면 함께 바꾼다.
 */
function toRecipient(word: string): string {
  let recipient = ''
  for (const ch of word) {
    if (containsForbiddenNameChars(ch)) continue
    if (recipient.length + ch.length > MEMO_RECIPIENT_MAX) break
    recipient += ch
  }
  return recipient
}

/** 동사 앞 원문에서 첫 단어를 뗀 나머지. `철수#안녕`처럼 공백이 없으면 빈 문자열이다. */
function rawBodyOf(head: string): string {
  const firstSpace = head.indexOf(' ')
  return firstSpace < 0 ? '' : head.slice(firstSpace + 1)
}

/** 메모 한 줄을 와이어 명령으로 푼다. head는 동사 앞 원문(앞뒤 공백 제거)이다. */
export function interpretMemoCommand(
  parsed: ParsedCommandLine,
  head: string,
): CommandLineInterpretation {
  const [recipientArg, bodyArg] = parsed.args
  if (!recipientArg || !bodyArg) return reject(MEMO_TEXT.usage)
  const recipient = toRecipient(recipientArg.word)
  if (recipient === '') return reject(MEMO_TEXT.noSuchUser)
  // 이름 뒤 연속 공백은 normalizeChatText가 앞뒤 공백과 함께 버린다.
  const text = truncateLegacyBytes(normalizeChatText(rawBodyOf(head)), MEMO_LINE_MAX_BYTES)
  return command({ type: 'memo:write', recipient, text })
}
