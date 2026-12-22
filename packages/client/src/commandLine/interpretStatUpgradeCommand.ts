// 향상의 입력란 해석(stat-upgrade-purchase 스펙 §3.6, D14). 원본은 `buy_states`(command11.c:942-)다.
// - 원본처럼 첫 인자(str[1])만 읽는다. 둘째 이후 인자·서수·동사 값은 버린다.
// - 로컬 거부가 없다. 원본은 직업(U1)을 인자 유무(U2)보다 먼저 보므로 인자가 없어도 target 없이 보내
//   서버가 순서대로 판정하게 한다.

import { STAT_UPGRADE_WORDS } from 'shared/protocol'

import type { ParsedCommandLine } from './tokenizeCommandLine.js'
import { command, type CommandLineInterpretation } from './types.js'

/** 향상 한 줄을 와이어 명령으로 푼다. 표에 없는 단어는 `unknown`이다(정확 일치). */
export function interpretStatUpgradeCommand(parsed: ParsedCommandLine): CommandLineInterpretation {
  const [first] = parsed.args
  if (first === undefined) return command({ type: 'progress:statUpgrade' })
  const target = STAT_UPGRADE_WORDS.get(first.word) ?? 'unknown'
  return command({ type: 'progress:statUpgrade', target })
}
