// 오라클 chg_name(command8.c:1021-1103)·moon_set(:1105-1147)의 입력란 해석(item-rename-stone-memory 스펙 §3.6).
// SOV — `검 새이름 명명`은 물건·이름, `초인 기억`은 물건 하나다. 명명은 원본처럼 원문 줄을 다시 읽어
// 둘째 단어의 숫자를 서수로, 나머지를 이름으로 삼는다(D4). 대상 이름은 토크나이저의 첫 인자다.
// 로컬 거부는 원본에서 대상 해석보다 앞서는 인자 수 판정과 와이어가 받지 못하는 서수뿐이다. 원본 atoi는 int로
// 잘려 2^32+1 같은 극단 서수가 1이 되지만(플랫폼 의존), 포트는 범위 밖으로 보고 거부한다.

import {
  ITEM_RENAME_MAX_BYTES,
  RENAME_REMEMBER_TEXT,
  stripForbiddenNameChars,
  truncateLegacyBytes,
} from 'shared/protocol'

import { toArgNameForm, toNameForm, truncateTarget } from './argForms.js'
import type { ParsedCommandLine } from './tokenizeCommandLine.js'
import { command, reject, type CommandLineInterpretation } from './types.js'

/** C `isspace`(C 로캘) — 공백·탭·줄바꿈·수직 탭·폼 피드·캐리지 리턴. */
const C_SPACES: ReadonlySet<string> = new Set([' ', '\t', '\n', '\v', '\f', '\r'])

function isCSpace(ch: string): boolean {
  return C_SPACES.has(ch)
}

function isNotCSpace(ch: string): boolean {
  return !C_SPACES.has(ch)
}

/** C `isdigit` — ASCII 숫자만. */
function isAsciiDigit(ch: string): boolean {
  return ch >= '0' && ch <= '9'
}

/** from부터 pred를 만족하는 글자를 건너뛴 자리. */
function skipWhile(text: string, from: number, pred: (ch: string) => boolean): number {
  let i = from
  while (i < text.length && pred(text.charAt(i))) i++
  return i
}

/** 원문 재해석 결과 — 서수(숫자가 없으면 1)와 정규화 전 이름. */
export type RenameLine = { ordinal: number; rawName: string }

/**
 * 원본 :1043-1083처럼 원문 줄을 다시 읽는다. 마지막 `' '`에서 동사를 떼고(cut_command), 앞 공백 → 첫 단어 →
 * 공백을 건너뛴 뒤 ASCII 숫자면 숫자 열을 서수로 읽는다(:1051-1053). 숫자·공백을 건너뛴 나머지가 이름이다
 * (:1080-1083) — 안쪽·끝 공백은 그대로 둔다.
 */
export function parseRenameLine(line: string): RenameLine {
  const lastSpace = line.lastIndexOf(' ')
  const head = lastSpace < 0 ? '' : line.slice(0, lastSpace)
  const afterWord = skipWhile(head, skipWhile(head, 0, isCSpace), isNotCSpace)
  const digitsStart = skipWhile(head, afterWord, isCSpace)
  const digitsEnd = skipWhile(head, digitsStart, isAsciiDigit)
  const ordinal = digitsEnd > digitsStart ? Number(head.slice(digitsStart, digitsEnd)) : 1
  return { ordinal, rawName: head.slice(skipWhile(head, digitsEnd, isCSpace)) }
}

/**
 * 명명 — 인자 수(:1036-1040) 다음 원문 재해석 서수가 와이어 범위 밖이면 "그런 물건은 없어요."다. 이름은
 * 금지 문자를 지운 뒤 바이트 폭 79 안으로 자르고(D5·D7), 비어도 보낸다(D6). 자른 뒤 공백만 남으면 빈 이름이다.
 */
export function interpretRenameCommand(
  parsed: ParsedCommandLine,
  line: string,
): CommandLineInterpretation {
  const [targetArg, nameArg] = parsed.args
  if (!targetArg || !nameArg) return reject(RENAME_REMEMBER_TEXT.renameUsage)
  const { ordinal, rawName } = parseRenameLine(line)
  const target = toNameForm(truncateTarget(targetArg.word), ordinal)
  if (!target) return reject(RENAME_REMEMBER_TEXT.noSuchObject)
  const cut = truncateLegacyBytes(stripForbiddenNameChars(rawName), ITEM_RENAME_MAX_BYTES)
  const name = cut.trim() === '' ? '' : cut
  return command({ type: 'item:rename', ...target, name })
}

/** 기억 — 인자 없음(:1114-1118)과 서수 범위 밖만 거부한다. 둘째 이후 인자는 원본처럼 읽지 않는다. */
export function interpretRememberCommand(parsed: ParsedCommandLine): CommandLineInterpretation {
  const [targetArg] = parsed.args
  if (!targetArg) return reject(RENAME_REMEMBER_TEXT.rememberUsage)
  const target = toArgNameForm(targetArg)
  if (!target) return reject(RENAME_REMEMBER_TEXT.noSuchObject)
  return command({ type: 'item:remember', ...target })
}
