/**
 * 채팅 본문·이름 정규화 — 화자 위조를 막는 금지 문자 집합의 단일 출처.
 *
 * 본문 금지 집합 = `\p{Cc}`(C0·U+007F·C1 제어문자) + `\p{Bidi_Control}`(LRM·RLM·ALM, LRE–RLO,
 * LRI–PDI) + 줄·문단 구분자(U+2028·U+2029) + 보이지 않는 문자(U+00AD·U+180E·U+200B·U+2060–U+2064·
 * U+FEFF 폭 0 서식 문자, U+115F·U+1160·U+3164·U+FFA0 한글 채움 문자). `\p{Cf}` 전체를 막지는 않는다.
 * ZWNJ(U+200C)·ZWJ(U+200D)는 결합 이모지·문자 결합에 쓰이므로 본문에서는 허용하되, 이것과 공백만
 * 남은 본문은 빈 본문으로 본다. 이름 금지 집합은 본문 금지 집합에 ZWNJ·ZWJ를 더한 것이다.
 *
 * 서버 채팅 핸들러가 전달 전에 본문을 한 줄로 정규화하고, 아웃바운드 계약(chat:said.text)이
 * 같은 집합으로 금지 문자 부재를 단언한다. 리터럴 제어문자 대신 `\p{Cc}`·`\p{Bidi_Control}`과
 * 이스케이프를 써서 ESLint `no-control-regex`에 걸리지 않는다.
 */

// 제어문자를 뺀 본문 제거 대상: 양방향 서식 문자, 줄·문단 구분자, 폭 0 서식 문자, 한글 채움 문자.
const REMOVABLE_CLASS =
  '\\p{Bidi_Control}\\u2028\\u2029' +
  '\\u00AD\\u180E\\u200B\\u2060-\\u2064\\uFEFF' +
  '\\u115F\\u1160\\u3164\\uFFA0'

const REMOVABLE_RE = new RegExp(`[${REMOVABLE_CLASS}]`, 'gu')
// `\p{Cc}`는 C0·U+007F·C1 제어문자와 정확히 같다.
const CONTROL_RUN_RE = /\p{Cc}+/gu
const FORBIDDEN_CHAT_CLASS = `\\p{Cc}${REMOVABLE_CLASS}`
// ZWNJ·ZWJ — 본문에서는 허용, 이름에서는 금지, 빈 본문 판정에서는 보이지 않는 문자로 센다.
const JOINER_CLASS = '\\u200C\\u200D'
const FORBIDDEN_CHAT_RE = new RegExp(`[${FORBIDDEN_CHAT_CLASS}]`, 'u')
// 지우기 전용(replace만 쓴다 — test()와 섞지 않아 lastIndex 문제가 없다).
const FORBIDDEN_CHAT_GLOBAL_RE = new RegExp(`[${FORBIDDEN_CHAT_CLASS}]`, 'gu')
const FORBIDDEN_NAME_RE = new RegExp(`[${FORBIDDEN_CHAT_CLASS}${JOINER_CLASS}]`, 'u')
// 공백과 ZWNJ·ZWJ만 남은 본문 — 보이는 글자가 없으므로 빈 본문으로 본다.
const BLANK_BODY_RE = new RegExp(`^[\\s${JOINER_CLASS}]*$`, 'u')

/**
 * 채팅 본문을 한 줄로 정규화한다.
 *
 * 순서 고정: ① 서식·구분자·보이지 않는 문자 제거 → ② 제어문자 연속 구간을 공백 하나로 →
 * ③ 앞뒤 공백 제거 → ④ 공백·ZWNJ·ZWJ만 남았으면 빈 문자열.
 * ①을 먼저 해야 `\n\u200E\n` 같은 입력이 공백 하나로 접힌다.
 */
export function normalizeChatText(text: string): string {
  const trimmed = text.replace(REMOVABLE_RE, '').replace(CONTROL_RUN_RE, ' ').trim()
  return BLANK_BODY_RE.test(trimmed) ? '' : trimmed
}

/** 본문이 본문 금지 집합의 문자를 하나라도 담으면 true. ZWNJ·ZWJ는 담아도 false다. */
export function containsForbiddenChatChars(text: string): boolean {
  return FORBIDDEN_CHAT_RE.test(text)
}

/**
 * 본문 금지 집합의 문자를 지우기만 한다. `normalizeChatText`와 달리 앞뒤 공백을 자르거나
 * 제어문자 자리를 공백으로 접지 않는다 — 우편 줄 들여쓰기 보존(post-office-mail D7).
 */
export function stripForbiddenChatChars(text: string): string {
  return text.replace(FORBIDDEN_CHAT_GLOBAL_RE, '')
}

/** 이름이 본문 금지 집합 또는 ZWNJ·ZWJ를 하나라도 담으면 true. */
export function containsForbiddenNameChars(text: string): boolean {
  return FORBIDDEN_NAME_RE.test(text)
}

const FORBIDDEN_NAME_GLOBAL_RE = new RegExp(FORBIDDEN_NAME_RE, 'gu') // replace 전용
/**
 * 이름 금지 집합(본문 금지 집합 + ZWNJ·ZWJ)의 문자를 지우기만 한다. 공백·괄호는 그대로
 * 두고 앞뒤를 자르지 않는다 — 명명 새김 이름 정규화(item-rename-stone-memory).
 */
export function stripForbiddenNameChars(text: string): string {
  return text.replace(FORBIDDEN_NAME_GLOBAL_RE, '')
}
