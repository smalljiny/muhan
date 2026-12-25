/**
 * 채팅 본문·이름 정규화 — 화자 위조를 막는 금지 문자 집합의 단일 출처.
 *
 * 본문 금지 집합 = `\p{Cc}`(C0·U+007F·C1 제어문자) + `\p{Bidi_Control}`(LRM·RLM·ALM, LRE–RLO,
 * LRI–PDI) + 줄·문단 구분자(U+2028·U+2029) + 보이지 않는 문자(U+00AD·U+180E·U+200B·U+2060–U+2064·
 * U+FEFF 폭 0 서식 문자, U+115F·U+1160·U+3164·U+FFA0 한글 채움 문자). `\p{Cf}` 전체를 막지는 않는다.
 * ZWNJ(U+200C)·ZWJ(U+200D)와 변이 선택자·태그 같은 그 밖의 Default_Ignorable 문자는 결합 이모지·문자
 * 결합에 쓰이므로 본문에서는 허용하되, 이것과 점자 빈칸(U+2800)·거의 보이지 않는 문자(U+FFF9–U+FFFC·
 * U+110BD·U+110CD·U+13430–U+13440·U+16FE4·U+1D159)·공백만 남은 본문은 빈 본문으로 본다.
 * 이름 금지 집합은 본문 금지 집합에 ZWNJ·ZWJ, Default_Ignorable 전체, 점자 빈칸, 거의 보이지 않는 문자,
 * 짝 없는 서로게이트를 더한 것이다. 아랍 숫자 기호(U+0600 등)처럼 화면에 보이는 서식 문자는 막지 않는다.
 *
 * 결합 문자(`\p{M}`)는 어느 금지 집합에도 넣지 않는다(이름 집합에 든 보이지 않는 것은 제외). 대신 `normalizeChatText`,
 * `stripForbiddenChatChars`, `cleanGivenNameText`가 이어진 결합 문자를 셋까지만 남긴다 — 수십 개를 쌓으면 이웃 줄을
 * 덮는다(stacked-marks-limit 스펙 §3.1). 사람·패거리를 가리키는 이름에 쓰는 `stripForbiddenNameChars`는 줄이지 않는다.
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
// Unicode 17.0 DerivedCoreProperties `Default_Ignorable_Code_Point` 전체(17개 범위). 브라우저와 Node의
// 유니코드 버전이 달라도 판정이 같도록 속성 대신 열거한다. 엔진의 속성과 어긋나면
// chatText.invisible.test.ts의 드리프트 테스트가 실패한다 — 그때 이 범위를 갱신한다.
// 결합 문자(U+034F·U+17B4·U+180B·U+FE00 범위)를 맨 앞에 모은 것은 ESLint no-misleading-character-class가
// 앞 글자와의 결합으로 읽지 않게 하려는 것이다. 같은 이유로 INVISIBLE_CLASS는 ZWJ를 맨 뒤에 둔다.
const DEFAULT_IGNORABLE_CLASS =
  '\\u034F\\u17B4-\\u17B5\\u180B-\\u180F\\uFE00-\\uFE0F' +
  '\\u00AD\\u061C\\u115F-\\u1160\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u206F\\u3164\\uFEFF\\uFFA0' +
  '\\uFFF0-\\uFFF8\\u{1BCA0}-\\u{1BCA3}\\u{1D173}-\\u{1D17A}\\u{E0000}-\\u{E0FFF}'
// 점자 빈칸 — Default_Ignorable도 공백도 아니지만 빈칸으로 그려진다.
const BRAILLE_BLANK = '\\u2800'
// 글자 모양이 없거나 거의 없는 문자 — 행간 주석·물체 자리, 카이티 숫자 기호, 이집트 문자 배치 기호, 거란 소자
// 채움 문자, 음표 빈 머리. 결합 문자 U+13440은 범위의 끝에, U+16FE4는 그 바로 뒤에 두어 ESLint
// no-misleading-character-class가 앞 글자와의 결합으로 읽지 않는다(결합 문자끼리는 세지 않는다).
const NEARLY_INVISIBLE_CLASS =
  '\\uFFF9-\\uFFFC\\u{110BD}\\u{110CD}\\u{13430}-\\u{13440}\\u{16FE4}\\u{1D159}'
// 본문에서는 남기지만 이름에서는 금지하고, 빈 본문 판정에서는 보이지 않는 문자로 센다.
const INVISIBLE_CLASS = `${DEFAULT_IGNORABLE_CLASS}${NEARLY_INVISIBLE_CLASS}${BRAILLE_BLANK}${JOINER_CLASS}`
const FORBIDDEN_CHAT_RE = new RegExp(`[${FORBIDDEN_CHAT_CLASS}]`, 'u')
// 지우기 전용(replace만 쓴다 — test()와 섞지 않아 lastIndex 문제가 없다).
const FORBIDDEN_CHAT_GLOBAL_RE = new RegExp(`[${FORBIDDEN_CHAT_CLASS}]`, 'gu')
// `\p{Cs}`(u 플래그에서는 짝 없는 서로게이트만) — 남겨 두면 사이의 금지 문자를 지울 때 두 반쪽이 붙어
// U+E0041 같은 새 금지 문자가 된다.
const FORBIDDEN_NAME_RE = new RegExp(`[${INVISIBLE_CLASS}${FORBIDDEN_CHAT_CLASS}\\p{Cs}]`, 'u')
// 공백과 보이지 않는 문자만 남은 본문 — 보이는 글자가 없으므로 빈 본문으로 본다.
const BLANK_BODY_RE = new RegExp(`^[\\s${INVISIBLE_CLASS}]*$`, 'u')

/** 이어진 결합 문자 가운데 남기는 수. */
export const MAX_STACKED_MARKS = 3
const MARK_RE = /\p{M}/gu
// 결합 문자와 Default_Ignorable 문자가 잇달아 있는 구간 — ZWJ나 태그를 사이에 끼워 수를 다시 시작하지 못한다.
const MARK_RUN_RE = new RegExp(`[\\p{M}${DEFAULT_IGNORABLE_CLASS}${JOINER_CLASS}]+`, 'gu')

/**
 * 구간마다 앞의 결합 문자 셋만 남긴다. 구간 안의 연결자·태그는 지우지 않는다. 변이 선택자는 결합 문자로 센다.
 * 구간끼리 겹치지 않고 구간마다 한 번만 훑으므로 걸리는 시간은 글 길이에 비례한다.
 */
function limitStackedMarks(text: string): string {
  return text.replace(MARK_RUN_RE, (run) => {
    let count = 0
    return run.replace(MARK_RE, (mark) => {
      count += 1
      return count <= MAX_STACKED_MARKS ? mark : ''
    })
  })
}

/**
 * 채팅 본문을 한 줄로 정규화한다.
 *
 * 순서 고정: ① 서식·구분자·보이지 않는 문자 제거 → ② 제어문자 연속 구간을 공백 하나로 →
 * ③ 이어진 결합 문자를 셋까지만 남기고 앞뒤 공백 제거 → ④ 공백·보이지 않는 문자만 남았으면 빈 문자열.
 * ①을 먼저 해야 `\n\u200E\n` 같은 입력이 공백 하나로 접히고, 금지 문자를 끼운 결합 문자도 한 구간으로 센다.
 */
export function normalizeChatText(text: string): string {
  const oneLine = text.replace(REMOVABLE_RE, '').replace(CONTROL_RUN_RE, ' ')
  const trimmed = limitStackedMarks(oneLine).trim()
  return BLANK_BODY_RE.test(trimmed) ? '' : trimmed
}

/** 본문이 본문 금지 집합의 문자를 하나라도 담으면 true. ZWNJ·ZWJ는 담아도 false다. */
export function containsForbiddenChatChars(text: string): boolean {
  return FORBIDDEN_CHAT_RE.test(text)
}

/**
 * 본문 금지 집합의 문자를 지우고 이어진 결합 문자를 셋까지만 남긴다. `normalizeChatText`와 달리 앞뒤 공백을 자르거나
 * 제어문자 자리를 공백으로 접지 않는다 — 우편 줄 들여쓰기 보존(post-office-mail D7).
 */
export function stripForbiddenChatChars(text: string): string {
  return limitStackedMarks(text.replace(FORBIDDEN_CHAT_GLOBAL_RE, ''))
}

/** 이름이 이름 금지 집합(머리 주석)의 문자를 하나라도 담으면 true. */
export function containsForbiddenNameChars(text: string): boolean {
  return FORBIDDEN_NAME_RE.test(text)
}

const FORBIDDEN_NAME_GLOBAL_RE = new RegExp(FORBIDDEN_NAME_RE, 'gu') // replace 전용
/**
 * 이름 금지 집합(머리 주석)의 문자를 지우기만 한다. 공백·괄호는 그대로
 * 두고 앞뒤를 자르지 않는다 — 명명 새김 이름 정규화(item-rename-stone-memory).
 */
export function stripForbiddenNameChars(text: string): string {
  return text.replace(FORBIDDEN_NAME_GLOBAL_RE, '')
}

/**
 * 사람이 지어 붙인 글(칭호·묘사·물건 이름)에서 이름 금지 집합의 문자를 지우고 이어진 결합 문자를 셋까지만 남긴다.
 *
 * 사람이나 패거리를 가리키거나 견주는 이름에는 쓰지 않는다 — 줄어든 이름이 다른 사람의 이름과 같아져 답장과
 * 조회가 그 사람에게 간다. 그런 이름에는 `stripForbiddenNameChars`를 쓴다. 새 캐릭터 이름은 결과가 입력과 같은지
 * 판정하는 데만 쓰고 바꾸지 않는다.
 */
export function cleanGivenNameText(text: string): string {
  return limitStackedMarks(stripForbiddenNameChars(text))
}
