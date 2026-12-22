// 결혼·이혼·사랑말의 입력란 해석(marriage-commands 스펙 §3.7, D15).
// 원본은 marriage(command11.c:1112-1228)·m_send(:1235-1274)·divorce(:1279-1339)다.
// - 결혼식장·나이·기혼 판정이 인자 없음보다 먼저라 빈 인자도 보내고 서버가 원본 순서로 판정한다.
//   로컬 거부는 와이어가 받지 못하는 상한 초과뿐이다.
// - 결혼은 첫 인자만 읽고 서수는 보지 않는다(원본 str[1]). 이혼은 인자를 보지 않는다.
// - 사랑말은 원문 본문이 필요해 해석 진입점이 동사 앞 원문을 넘긴다.

import {
  MARRIAGE_TEXT,
  marriageMarryCommandSchema,
  marriageSayCommandSchema,
} from 'shared/protocol'

import { CHAT_LOCAL_REJECT } from './interpretChatCommand.js'
import type { ParsedCommandLine } from './tokenizeCommandLine.js'
import { command, reject, type CommandLineInterpretation } from './types.js'

type MarriageHandler = 'marriage' | 'divorce'

/** 클라이언트에서 끝나는 결혼 거부의 문구. */
export const MARRIAGE_LOCAL_REJECT = {
  notFound: MARRIAGE_TEXT.notFound,
  tooLong: CHAT_LOCAL_REJECT.tooLong,
} as const

// 상한 판정용 필드 스키마 — 상한의 단일 출처는 shared 와이어 스키마다.
const TARGET_SCHEMA = marriageMarryCommandSchema.shape.target
const SAY_TEXT_SCHEMA = marriageSayCommandSchema.shape.text

/** 결혼 — 이름 상한을 넘으면 서버도 찾지 못하므로 같은 문구(command11.c:1156)로 거부한다. */
function interpretMarry(parsed: ParsedCommandLine): CommandLineInterpretation {
  const target = parsed.args[0]?.word ?? ''
  if (!TARGET_SCHEMA.safeParse(target).success) return reject(MARRIAGE_LOCAL_REJECT.notFound)
  return command({ type: 'marriage:marry', target })
}

/** 결혼·이혼 한 줄을 와이어 명령 또는 로컬 거부로 푼다. */
export function interpretMarriageCommand(
  handler: MarriageHandler,
  parsed: ParsedCommandLine,
): CommandLineInterpretation {
  return handler === 'marriage' ? interpretMarry(parsed) : command({ type: 'marriage:divorce' })
}

/** 사랑말 — head는 동사 앞 원문(앞뒤 공백 제거)이다. 상한을 넘으면 자르지 않고 거부한다. */
export function interpretMarriageSay(head: string): CommandLineInterpretation {
  if (!SAY_TEXT_SCHEMA.safeParse(head).success) return reject(MARRIAGE_LOCAL_REJECT.tooLong)
  return command({ type: 'marriage:say', text: head })
}
