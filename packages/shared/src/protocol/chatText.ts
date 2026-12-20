/**
 * 채팅 본문 정규화 — 화자 위조를 막는 금지 문자 집합의 단일 출처.
 *
 * 서버 채팅 핸들러가 전달 전에 본문을 한 줄로 정규화하고, 아웃바운드 계약(chat:said.text)이
 * 같은 집합으로 금지 문자 부재를 단언한다. 리터럴 제어문자 대신 `\p{Cc}`와 이스케이프를 써서
 * ESLint `no-control-regex`에 걸리지 않는다.
 */

// 양방향 서식 문자(LRM·RLM, LRE–RLO, LRI–PDI)와 줄·문단 구분자.
const FORMAT_AND_SEPARATOR_CLASS = '\\u200E\\u200F\\u202A-\\u202E\\u2066-\\u2069\\u2028\\u2029'

const FORMAT_AND_SEPARATOR_RE = new RegExp(`[${FORMAT_AND_SEPARATOR_CLASS}]`, 'gu')
// `\p{Cc}`는 C0·U+007F·C1 제어문자와 정확히 같다.
const CONTROL_RUN_RE = /\p{Cc}+/gu
const FORBIDDEN_RE = new RegExp(`[\\p{Cc}${FORMAT_AND_SEPARATOR_CLASS}]`, 'u')

/**
 * 채팅 본문을 한 줄로 정규화한다.
 *
 * 순서 고정: ① 서식·구분자 제거 → ② 제어문자 연속 구간을 공백 하나로 → ③ 앞뒤 공백 제거.
 * ①을 먼저 해야 `\n\u200E\n` 같은 입력이 공백 하나로 접힌다.
 */
export function normalizeChatText(text: string): string {
  return text.replace(FORMAT_AND_SEPARATOR_RE, '').replace(CONTROL_RUN_RE, ' ').trim()
}

/** 본문이 제어문자·양방향 서식 문자·줄·문단 구분자를 하나라도 담으면 true. */
export function containsForbiddenChatChars(text: string): boolean {
  return FORBIDDEN_RE.test(text)
}
