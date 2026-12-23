import { MAIL_RECIPIENT_MAX, stripForbiddenNameChars } from 'shared'

/**
 * 보낸이 이름의 송출 정규화 — 우편과 메모가 함께 쓴다(stored-name-rule-gaps 스펙 §3.3).
 *
 * 저장 스키마는 이름의 금지 문자를 검사하지 않으므로(#338) 규칙보다 먼저 저장된 이름이 남아 있을 수
 * 있다. 이름 하나 때문에 목록 전체가 버려지지 않게, 두 이벤트의 이름 검사를 늘 통과하는 값으로
 * 바꾼다. 상한은 우편의 것을 쓴다 — 메모의 `MEMO_RECIPIENT_MAX`도 같은 `CHAT_TARGET_MAX`(64자)다.
 */

/** 보이는 글자가 없는 보낸이 이름의 대체 — 클라이언트가 이름을 모를 때 쓰는 말과 같다. */
const UNKNOWN_SENDER = '누군가'

/** 저장된 보낸이 이름을 송출 이름으로 바꾼다. 코드 포인트로 잘라 이모지를 반쪽 내지 않는다. */
export function toSenderName(stored: string): string {
  const name = [...stripForbiddenNameChars(stored)].slice(0, MAIL_RECIPIENT_MAX).join('')
  return name.trim() === '' ? UNKNOWN_SENDER : name
}
