import { containsForbiddenNameChars } from 'shared'

/** 운영 CLI(`ops:*`) 공용 출력 — env·DB 실패 종료 코드, 접속 문자열을 가리고 숨은 문자를 드러낸 줄과 이름. */
export const EXIT_FAILURE = 2

const MASK = '<접속 문자열>'

/** 접속 문자열의 스킴. 대소문자는 가리지 않는다. 아래 두 정규식도 이 모양을 쓴다. */
const ANY_SCHEME = /mongodb(?:\+srv)?:\/\//i
/** 스킴이 시작하는 자리마다 메시지를 나눈다. */
const SCHEME_START = new RegExp(`(?=${ANY_SCHEME.source})`, 'i')
const SCHEME = new RegExp(`^${ANY_SCHEME.source}`, 'i')

/** 스킴 뒤에 가릴 것이 없는 모양 — 공백이나 끝, 또는 닫는 따옴표와 그 뒤의 공백·구두점·끝. */
const NOTHING_TO_MASK = /^(?:["'](?:[\s,.;:)\]}]|$)|\s|$)/

/** 스킴으로 시작해 다음 스킴 앞에서 끝나는 조각 하나를 가린다. 스킴이 없는 조각은 그대로 준다. */
function maskSegment(segment: string): string {
  const scheme = SCHEME.exec(segment)?.[0]
  if (scheme === undefined) return segment

  const lastAt = segment.lastIndexOf('@')
  if (lastAt === -1 && NOTHING_TO_MASK.test(segment.slice(scheme.length))) return segment

  const tail = segment.slice(lastAt === -1 ? scheme.length : lastAt + 1)
  return MASK + tail.replace(/^\S+/, '')
}

/**
 * 오류 메시지에 섞여 들어올 수 있는 접속 문자열(비밀번호 포함)을 가린다. 스킴마다 다음 스킴이나 메시지
 * 끝까지를 범위로 본다.
 *
 * 1. 범위에 `@`가 있으면 마지막 `@`와 그 뒤에 이어진 글자(호스트)까지 가린다. 비밀번호에 공백이나 `@`가
 *    있어도 남지 않게 하려는 것이라, 뒤에 오는 다른 `@`까지 넓게 가릴 수 있다.
 * 2. `@`가 없고 스킴만 적힌 안내 문구(`"mongodb://",`)면 그대로 둔다.
 * 3. 그 밖에는 공백 앞까지 가린다.
 */
function maskConnectionStrings(message: string): string {
  return message.split(SCHEME_START).map(maskSegment).join('')
}

/** 문자열 안 어디든 접속 문자열의 스킴이 있는지 본다. */
export const containsConnectionScheme = (text: string): boolean => ANY_SCHEME.test(text)

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * 오류나 문자열을 접속 문자열을 가리고 숨은 문자를 드러낸 한 줄로 만든다. 줄바꿈을 비롯한 공백류는 이어진
 * 만큼 보통 공백 하나가 된다.
 *
 * 가리는 규칙이 원문의 공백을 보고 범위를 정하므로 가리기가 먼저고, 줄바꿈이 `\u000a`로 나오지 않게 공백을
 * 줄인 뒤에 드러낸다. 파일 경로를 그대로 읽게 역슬래시는 늘리지 않는다.
 */
export function maskedMessage(value: unknown): string {
  return escapeHiddenChars(maskConnectionStrings(errorMessage(value)).replace(/\s+/g, ' '))
}

/** DB 오류를 stderr 한 줄로 만든다. 접속 문자열은 가리고 숨은 문자는 드러낸다. */
export function dbErrorLine(error: unknown): string {
  return `DB 오류: ${maskedMessage(error)}`
}

/** 이름 금지 집합에 없어도 드러내는 분류 — 제어·서식 문자와 줄·문단 구분자. */
const HIDDEN_CATEGORY = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u

const escapeCodeUnits = (text: string): string =>
  text
    .split('')
    .map((unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, '0')}`)
    .join('')

/** 숨은 문자(이름 금지 문자와 `HIDDEN_CATEGORY`)를 코드 유닛마다 `\uXXXX`로 바꾼다. */
export function escapeHiddenChars(text: string): string {
  return Array.from(text, (char) =>
    containsForbiddenNameChars(char) || HIDDEN_CATEGORY.test(char) ? escapeCodeUnits(char) : char,
  ).join('')
}

/**
 * 이름을 따옴표 없이 찍을 모양으로 바꾼다. 역슬래시를 먼저 늘려, 글자 그대로 `\u2800`이 든 이름과 점자 빈칸이
 * 든 이름이 다르게 보인다. 출력에만 쓰고 저장하거나 견주지 않는다.
 */
export const nameText = (name: string): string => escapeHiddenChars(name.replaceAll('\\', '\\\\'))
