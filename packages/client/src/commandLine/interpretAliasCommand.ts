// 줄·줄임말 동사(ply_aliases)의 입력란 해석(command-aliases 스펙 §1.1.1·§3.3, D6·D8·D19, 계획 OQ8·OQ9).
// - 갈래는 토크나이저 인자 수다: 0개 목록, 1개 삭제, 2개 이상 정의(원본 `alias.c:162-226`의 num).
// - 이름은 첫 인자(소문자화된 parse 결과, 원본 str[1])에서 `숫자` 접두를 뗀 값이다(alias.c:175-177).
// - 본문은 동사 앞 원문(head, 원본 fullstr의 마지막 공백 앞)의 첫 공백 뒤다. 공백이 없으면 첫 `#` 뒤다(OQ9).
// - 서버 스키마가 막을 값은 보내지 않고 원문 문구로 로컬 거부한다(OQ8) — 마지막에 명령 스키마로 한 번 더 확인한다.

import {
  ALIAS_BODY_MAX,
  ALIAS_NAME_MAX_BYTES,
  ALIAS_TEXT,
  aliasDefineCommandSchema,
  aliasDeleteCommandSchema,
  containsForbiddenChatChars,
  containsForbiddenNameChars,
  legacyByteWidth,
} from 'shared/protocol'

import type { ParsedCommandLine } from './tokenizeCommandLine.js'
import { command, reject, type CommandLineInterpretation } from './types.js'

/** 숫자 이름을 만드는 접두(원본 EUC-KR 4바이트 `숫자`). */
const NUMBER_NAME_PREFIX = '숫자'
/** 원본 정의 금지 코드(`alias.c:196`, 파일 구분자). */
const RESERVED_NAME = '~!'

/** 첫 인자에서 `숫자` 접두를 뗀 이름. 접두 뒤가 비면 그대로 둔다. */
function aliasNameOf(word: string): string {
  return word.startsWith(NUMBER_NAME_PREFIX) && word.length > NUMBER_NAME_PREFIX.length
    ? word.slice(NUMBER_NAME_PREFIX.length)
    : word
}

/** 이름이 서버에 저장될 수 없는지 — 원본 바이트 폭 14 초과 또는 이름 금지 문자. */
function isUnstorableName(name: string): boolean {
  return legacyByteWidth(name) > ALIAS_NAME_MAX_BYTES || containsForbiddenNameChars(name)
}

/** 동사 앞 원문에서 본문을 고른다 — 첫 공백 뒤, 공백이 없으면 첫 `#` 뒤(OQ9), 둘 다 없으면 빈 값. 앞뒤 공백 제거. */
function aliasBodyOf(head: string): string {
  const space = head.indexOf(' ')
  const start = space >= 0 ? space : head.indexOf('#')
  // 경계가 없으면(공백류 문자만 있던 본문이 trim으로 사라진 경우) 본문은 비어 스키마 확인에서 거부된다.
  if (start < 0) return ''
  return head.slice(start + 1).trim()
}

/** 삭제 — 저장될 수 없는 이름은 서버에도 없으므로 로컬로 "없습니다"를 낸다(OQ8, alias.c:191). */
function interpretDelete(name: string): CommandLineInterpretation {
  if (isUnstorableName(name)) return reject(ALIAS_TEXT.notFound)
  const parsed = aliasDeleteCommandSchema.safeParse({ type: 'alias:delete', name })
  return parsed.success ? command(parsed.data) : reject(ALIAS_TEXT.reservedName)
}

/** 정의 — `~!`·이름 금지 문자 → 이름 폭 → 본문 길이 → 본문 금지 문자 순서로 로컬 거부한다(alias.c:196-213). */
function interpretDefine(name: string, head: string): CommandLineInterpretation {
  if (name === RESERVED_NAME || containsForbiddenNameChars(name))
    return reject(ALIAS_TEXT.reservedName)
  if (legacyByteWidth(name) > ALIAS_NAME_MAX_BYTES) return reject(ALIAS_TEXT.nameTooLong)
  const body = aliasBodyOf(head)
  if (body.length > ALIAS_BODY_MAX) return reject(ALIAS_TEXT.lineTooLong)
  if (containsForbiddenChatChars(body)) return reject(ALIAS_TEXT.reservedName)
  const parsed = aliasDefineCommandSchema.safeParse({ type: 'alias:define', name, body })
  return parsed.success ? command(parsed.data) : reject(ALIAS_TEXT.reservedName)
}

/**
 * 줄·줄임말 줄 하나를 토크나이저 결과와 동사 앞 원문(앞뒤 공백 제거)으로 해석한다. 던지지 않는다.
 * head는 원문 줄(앞뒤 공백 제거)의 마지막 공백 앞부분이다(해석 진입점의 chatHeadOf).
 */
export function interpretAliasCommand(
  parsed: ParsedCommandLine,
  head: string,
): CommandLineInterpretation {
  const first = parsed.args[0]
  if (first === undefined) return command({ type: 'alias:list', purpose: 'show' })
  const name = aliasNameOf(first.word)
  return parsed.args.length === 1 ? interpretDelete(name) : interpretDefine(name, head)
}
