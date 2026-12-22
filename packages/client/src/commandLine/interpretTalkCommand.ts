// 오라클 talk(command8.c:798-869)의 입력란 인자 해석(monster-keyword-talk 스펙 §3.8·D16).
// SOV — 마지막 단어가 동사이고 앞 두 인자만 읽는다(원본 str[1]·str[2]). 둘째 인자의 서수(원본 val[2])와
// 셋째 이후 인자, 동사 값은 버린다. 숫자 단어는 토크나이저가 앞 인자의 서수로 접어 키워드가 되지 않는다.
// 인자 부족과 와이어가 받지 못하는 서수(0·음수·100 이상)만 원본 문구로 로컬 거부한다.

import { stripForbiddenChatChars, TALK_TEXT } from 'shared/protocol'

import { toArgNameForm, truncateTarget } from './argForms.js'
import type { ParsedCommandLine } from './tokenizeCommandLine.js'
import { command, reject, type CommandLineInterpretation } from './types.js'

/** 클라이언트에서 끝나는 대화 거부 문구 — 서버와 같은 원문 표를 참조한다(단일 출처). */
export const TALK_LOCAL_REJECT = {
  noArgs: TALK_TEXT.noArgs,
  notHere: TALK_TEXT.notHere,
} as const

/** 대화 동사의 인자를 `talk:ask` 또는 원본 거부 문구로 푼다. */
export function interpretTalkCommand(parsed: ParsedCommandLine): CommandLineInterpretation {
  const [creatureArg, keywordArg] = parsed.args
  if (!creatureArg) return reject(TALK_LOCAL_REJECT.noArgs)
  const creature = toArgNameForm(creatureArg)
  if (!creature) return reject(TALK_LOCAL_REJECT.notHere)
  // 와이어가 거부하는 금지 문자를 먼저 지우고 자른다. 남는 글자가 없으면 기본 대화다.
  const keyword = truncateTarget(stripForbiddenChatChars(keywordArg?.word ?? ''))
  return command({ type: 'talk:ask', ...creature, ...(keyword === '' ? {} : { keyword }) })
}
