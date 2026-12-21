// 줄임말 치환·분할 순수 함수(command-aliases 스펙 §3.4·D9·D10) — 원본 alias.c의 alias_cmd(:97-131)와
// command_separate(:269-320), command1.c cut_command(:670-685)를 옮긴다.
//
// 1. 이름 일치(:106-107): 토크나이저 동사(ASCII 소문자, 말하기면 `말`)와 완전 일치하는 첫 항목.
//    `!`로 시작하는 줄은 검사하지 않는다(D9 — `!` 반복은 포트에 없다).
// 2. 인자 머리(:279, cut_command): 줄을 먼저 trim하지 않고 마지막 `' '` 앞부분을 앞뒤 공백 제거한다.
//    말하기 줄 `안녕 하세요 `는 끝 공백이 마지막 공백이라 머리가 `안녕 하세요`다(chatHeadOf와 다르다).
// 3. 치환(:282-311): `$*` → 인자 머리, `$` + 숫자열 → 값으로 읽어(`$007` → 7) 1~16이면 그 단어(없으면 ''),
//    그 밖(0, 16 초과, 긴 숫자열의 int 오버플로 포함)은 `$`·숫자 모두 버린다 — 원본 오버플로는 미정의
//    동작이라 재현하지 않는다. `$` 뒤가 숫자·`*`가 아니면 `$`만 버린다. 치환 값은 다시 읽지 않는다.
// 4. 절단(:295, :299): 원본 바이트 폭 255 이하로 글자 경계에서 자른다.
// 5. 분할(:112-123): `;`로 나눠 앞 64칸만 남기고 빈 조각은 뺀다. 조각 공백은 다듬지 않는다.
import {
  ALIAS_EXPANDED_MAX_BYTES,
  ALIAS_SEGMENT_MAX,
  truncateLegacyBytes,
  type AliasEntry,
} from 'shared/protocol'
import { tokenizeCommandLine } from './tokenizeCommandLine.js'

/** 원본 sep[16] — `$N`으로 꺼낼 수 있는 단어 수. */
const ARG_WORD_MAX = 16
const REPEAT_PREFIX = '!'
const DOLLAR_TOKEN = /\$(\*|[0-9]*)/g

/** 마지막 `' '` 앞부분(앞뒤 공백 제거). 공백이 없으면 빈 문자열이다. */
export function aliasArgHead(line: string): string {
  const lastSpace = line.lastIndexOf(' ')
  return lastSpace < 0 ? '' : line.slice(0, lastSpace).trim()
}

/** 본문의 `$*`·`$N`을 인자 머리로 치환한다(절단 전). 함수 치환이라 치환 값을 다시 읽지 않는다. */
export function substituteAliasBody(body: string, head: string): string {
  const words = head.split(' ').filter((piece) => piece !== '')
  // `$` 뒤 `*`는 머리, 숫자열은 값(빈 숫자열 = 0 → 버림), 그 밖은 `$`만 버린다.
  return body.replace(DOLLAR_TOKEN, (_match, tail: string) => {
    if (tail === '*') return head
    const num = Number(tail)
    return num >= 1 && num <= ARG_WORD_MAX ? (words[num - 1] ?? '') : ''
  })
}

/** 줄임말 이름과 일치하면 펼친 조각들을, 일치하지 않으면 null을 돌려준다. */
export function expandAlias(table: readonly AliasEntry[], line: string): readonly string[] | null {
  if (table.length === 0 || line.startsWith(REPEAT_PREFIX)) return null
  const verb = tokenizeCommandLine(line).verb
  const matched = table.find((entry) => entry.name === verb)
  if (matched === undefined) return null
  const substituted = substituteAliasBody(matched.body, aliasArgHead(line))
  return truncateLegacyBytes(substituted, ALIAS_EXPANDED_MAX_BYTES)
    .split(';')
    .slice(0, ALIAS_SEGMENT_MAX)
    .filter((segment) => segment !== '')
}
