import { containsForbiddenNameChars } from 'shared'

/** 운영 CLI(`ops:*`) 공용 출력 — env·DB 실패 종료 코드, 접속 문자열을 가리고 숨은 문자를 드러낸 줄과 이름. */
export const EXIT_FAILURE = 2

const MASK = '<접속 문자열>'

/** 접속 문자열의 스킴. 대소문자는 가리지 않는다. `matchAll` 전용이다. */
const SCHEME = /mongodb(?:\+srv)?:\/\//gi

/** 이름 금지 집합에 없어도 드러내는 분류 — 제어·서식 문자와 줄·문단 구분자. */
const HIDDEN_CATEGORY = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u

/** 숨은 문자(이름 금지 문자와 `HIDDEN_CATEGORY`)인지 본다. 줄바꿈과 탭도 숨은 문자다. */
const isHiddenChar = (char: string): boolean =>
  containsForbiddenNameChars(char) || HIDDEN_CATEGORY.test(char)

/** 보통 공백(U+0020) 아닌 공백. 스킴을 찾을 때만 건너뛰고, 숨은 문자로 드러내지는 않는다. */
const NON_ASCII_SPACE = /(?! )\p{Zs}/u

/** 원문에서 스킴이 차지하는 자리(코드 유닛). `end`는 마지막 글자 다음이다. */
interface SchemeRange {
  readonly start: number
  readonly end: number
}

/** 글자 사이에 낀 숨은 문자와 보통 공백 아닌 공백을 무시하고 스킴을 모두 찾는다. 보통 공백은 무시하지 않는다. */
function findSchemes(text: string): readonly SchemeRange[] {
  let visible = ''
  /** `visible`의 코드 유닛마다 원문의 자리. */
  const offsets: number[] = []
  let offset = 0
  for (const char of text) {
    if (!isHiddenChar(char) && !NON_ASCII_SPACE.test(char)) {
      visible += char
      for (let unit = 0; unit < char.length; unit += 1) offsets.push(offset + unit)
    }
    offset += char.length
  }
  return Array.from(visible.matchAll(SCHEME), ({ index, 0: scheme }) => ({
    start: offsets[index]!,
    end: offsets[index + scheme.length - 1]! + 1,
  }))
}

/** 공백류 하나. `\s`는 BOM(U+FEFF)도 공백으로 보지만 BOM은 이어진 글자로 다룬다. */
const SPACE = /[^\S\ufeff]/
const SPACE_RUN = new RegExp(`${SPACE.source}+`, 'g')

/** 스킴 뒤에 가릴 것이 없는 모양 — 공백이나 끝, 또는 닫는 따옴표와 그 뒤의 공백·구두점·끝. */
const NOTHING_TO_MASK = new RegExp(`^(?:["'](?:${SPACE.source}|[,.;:)\\]}]|$)|${SPACE.source}|$)`)

/** 스킴으로 시작해 다음 스킴 앞에서 끝나는 조각 하나를 가린다. 스킴 길이에는 낀 숨은 문자와 공백도 든다. */
function maskSegment(segment: string, schemeLength: number): string {
  const lastAt = segment.lastIndexOf('@')
  if (lastAt === -1 && NOTHING_TO_MASK.test(segment.slice(schemeLength))) return segment

  const tail = segment.slice(lastAt === -1 ? schemeLength : lastAt + 1)
  const spaceAt = tail.search(SPACE)
  return MASK + (spaceAt === -1 ? '' : tail.slice(spaceAt))
}

/**
 * 오류 메시지에 섞여 들어올 수 있는 접속 문자열(비밀번호 포함)을 가린다. 스킴마다 다음 스킴이나 메시지
 * 끝까지를 범위로 본다. 숨은 문자와 보통 공백 아닌 공백을 무시하는 것은 스킴을 찾을 때뿐이고, 아래 규칙은
 * 원문에 적용한다.
 *
 * 1. 범위에 `@`가 있으면 마지막 `@`와 그 뒤에 이어진 글자(호스트)까지 가린다. 비밀번호에 공백이나 `@`가
 *    있어도 남지 않게 하려는 것이라, 뒤에 오는 다른 `@`까지 넓게 가릴 수 있다.
 * 2. `@`가 없고 스킴만 적힌 안내 문구(`"mongodb://",`)면 그대로 둔다.
 * 3. 그 밖에는 공백 앞까지 가린다.
 */
function maskConnectionStrings(message: string): string {
  const schemes = findSchemes(message)
  const segments = schemes.map(({ start, end }, index) =>
    maskSegment(message.slice(start, schemes[index + 1]?.start), end - start),
  )
  return message.slice(0, schemes[0]?.start) + segments.join('')
}

/** 문자열 안 어디든 접속 문자열의 스킴이 있는지 본다. 글자 사이에 숨은 문자나 보통 공백 아닌 공백이 끼어도 찾는다. */
export const containsConnectionScheme = (text: string): boolean => findSchemes(text).length > 0

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * 오류나 문자열을 접속 문자열을 가리고 숨은 문자를 드러낸 한 줄로 만든다. 줄바꿈을 비롯한 공백류는 이어진
 * 만큼 보통 공백 하나가 된다. BOM은 공백이 아니라 숨은 문자라서 `\ufeff`로 남는다.
 *
 * 가리는 규칙이 원문의 공백을 보고 범위를 정하므로 가리기가 먼저고, 줄바꿈이 `\u000a`로 나오지 않게 공백을
 * 줄인 뒤에 드러낸다. 파일 경로를 그대로 읽게 역슬래시는 늘리지 않는다.
 */
export function maskedMessage(value: unknown): string {
  return escapeHiddenChars(maskConnectionStrings(errorMessage(value)).replace(SPACE_RUN, ' '))
}

/** DB 오류를 stderr 한 줄로 만든다. 접속 문자열은 가리고 숨은 문자는 드러낸다. */
export function dbErrorLine(error: unknown): string {
  return `DB 오류: ${maskedMessage(error)}`
}

const escapeCodeUnits = (text: string): string =>
  text
    .split('')
    .map((unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, '0')}`)
    .join('')

/** 숨은 문자를 코드 유닛마다 `\uXXXX`로 바꾼다. */
export function escapeHiddenChars(text: string): string {
  return Array.from(text, (char) => (isHiddenChar(char) ? escapeCodeUnits(char) : char)).join('')
}

/**
 * 이름을 따옴표 없이 찍을 모양으로 바꾼다. 역슬래시를 먼저 늘려, 글자 그대로 `\u2800`이 든 이름과 점자 빈칸이
 * 든 이름이 다르게 보인다. 출력에만 쓰고 저장하거나 견주지 않는다.
 */
export const nameText = (name: string): string => escapeHiddenChars(name.replaceAll('\\', '\\\\'))
