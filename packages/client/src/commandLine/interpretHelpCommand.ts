// 오라클 help(command4.c:118-210)·welcome(command4.c:212)의 입력란 인자 해석(help-welcome-commands 스펙 §3.5).
// 도움말은 첫 인자(str[1])만 주제로 보고 서수·둘째 이후 인자는 버린다. 인자가 없으면 빈 주제로 보내
// 서버가 도움말 목록을 고르게 한다(c4:129, 동사 값은 읽지 않는다). 주제는 와이어 상한(32자)으로 자르고,
// handler는 동사 표에서 같은 규칙(정확 일치 → 첫 접두 일치)으로 고른 함수 이름이다(없으면 null — 서버가
// 주술 이름 등으로 고른다). 환영은 원본 함수가 인자를 읽지 않아 고정 프레임을 보낸다.
// 와이어가 받지 못하는 형태가 없어 로컬 거부도 없다.

import { truncateTarget } from './argForms.js'
import { resolveVerbEntry } from './resolveVerb.js'
import type { ParsedCommandLine } from './tokenizeCommandLine.js'
import { command, type CommandLineInterpretation } from './types.js'

/** 도움말·환영 동사의 오라클 함수 이름 — 동사 표(oracleVerbTable)의 handler 값. */
export type HelpHandler = 'help' | 'welcome'

/** 도움말·환영 동사의 인자를 info:query 명령으로 푼다. 던지지 않는다. */
export function interpretHelpCommand(
  handler: HelpHandler,
  parsed: ParsedCommandLine,
): CommandLineInterpretation {
  if (handler === 'welcome') return command({ type: 'info:query', action: 'welcome' })
  const [first] = parsed.args
  if (first === undefined) {
    return command({ type: 'info:query', action: 'help', topic: '', handler: null })
  }
  const topic = truncateTarget(first.word)
  const topicHandler = resolveVerbEntry(topic)?.handler ?? null
  return command({ type: 'info:query', action: 'help', topic, handler: topicHandler })
}
