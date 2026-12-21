// 우편 명령(편지보내기·편지받기·편지삭제)의 입력란 해석(post-office-mail 스펙 §3.6, 계획 Story 7). 원본 동사는
// global.c:324-326, 처리는 post.c:28-194다. 판정(우체국·받는 사람·우편함)은 모두 서버가 맡는다.
// - postsend — 첫 인자를 받는 사람으로 보낸다. 서수·둘째 이후 인자는 버린다. 인자가 없으면 recipient 없이 보내
//   서버가 "누구한테 편지를 보내시려구요?"(post.c:45)로 답한다. 토크나이저가 ASCII를 소문자로 바꾸므로
//   대문자화는 서버가 한다.
// - 받는 사람에서 이름 금지 문자를 지우고 와이어 상한(MAIL_RECIPIENT_MAX)으로 자른다. 지운 뒤 비면 인자 없이
//   보낸다 — 정상 입력에서 bad_payload가 나지 않게 한다(계획 결정 13).
// - postread·postdelete — 인자를 보지 않는다.

import { MAIL_RECIPIENT_MAX, containsForbiddenNameChars } from 'shared/protocol'
import type { ParsedCommandLine } from './tokenizeCommandLine.js'
import { command, type CommandLineInterpretation } from './types.js'

export type MailHandler = 'postsend' | 'postread' | 'postdelete'

/** 이름 금지 문자를 지우고 UTF-16 길이 상한 안에서 코드 포인트 단위로 자른다. */
function toRecipient(word: string): string {
  let recipient = ''
  for (const ch of word) {
    if (containsForbiddenNameChars(ch)) continue
    if (recipient.length + ch.length > MAIL_RECIPIENT_MAX) break
    recipient += ch
  }
  return recipient
}

/** 우편 동사 한 줄을 와이어 명령으로 푼다. 로컬 거부는 없다. */
export function interpretMailCommand(
  handler: MailHandler,
  parsed: ParsedCommandLine,
): CommandLineInterpretation {
  if (handler === 'postread') return command({ type: 'mail:read' })
  if (handler === 'postdelete') return command({ type: 'mail:delete' })
  const recipient = toRecipient(parsed.args[0]?.word ?? '')
  return command(recipient === '' ? { type: 'mail:compose' } : { type: 'mail:compose', recipient })
}
