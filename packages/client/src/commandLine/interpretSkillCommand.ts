// 자기 강화 기술(활보법·신원법·기공집결·살기충전·참선, class-self-buff-skills G6)의 입력란 해석.
// - 다섯 동사는 인자를 받지 않는다 — 입력된 인자는 버린다(D16, 원본 command9.c 함수가 cmnd를 읽지 않는다).
// - handler 값(원본 함수 이름)이 그대로 와이어 skill 값이다.

import type { SelfBuffSkill } from 'shared'

import type { ParsedCommandLine } from './tokenizeCommandLine.js'
import { command, type CommandLineInterpretation } from './types.js'

/** 자기 강화 기술 동사의 오라클 함수 이름 — 동사 표(oracleVerbTable)의 handler 값. */
export type SkillHandler = SelfBuffSkill

/** 자기 강화 기술 동사를 skill:selfBuff 명령으로 푼다. 인자는 쓰지 않는다. */
export function interpretSkillCommand(
  handler: SkillHandler,
  _parsed: ParsedCommandLine,
): CommandLineInterpretation {
  return command({ type: 'skill:selfBuff', skill: handler })
}
