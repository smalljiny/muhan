// 이동 확장 명령(귀환·경계·눌러, movement-command-extensions D13·D14)의 입력란 인자 해석.
// - 귀환(return_square)·경계(prepare)는 인자를 받지 않는다 — 입력된 인자는 버린다.
// - 눌러·밀어(special)는 첫 인자(str[1])가 지목 물건이다. 인자가 없으면 target 없이 보내 서버가
//   "무얼 누릅니까?"를 돌려주게 하고, 셋째 이후 인자는 버린다.
//
// 와이어가 받지 못하는 서수(0·음수·100 이상)는 보내지 않고 지목 실패 원문으로 로컬 거부한다
// (#264 D6·#272 P6 선례, 스펙 D14).

import { toArgNameForm } from './argForms.js'
import type { ParsedCommandLine } from './tokenizeCommandLine.js'
import { command, reject, type CommandLineInterpretation } from './types.js'

/** 클라이언트에서 끝나는 눌러 거부의 원문(special1.c 지목 실패). */
export const MOVEMENT_LOCAL_REJECT = {
  pushNotFound: '그같은 물건이 없습니다.',
} as const

/** 이동 확장 동사의 오라클 함수 이름 — 동사 표(oracleVerbTable)의 handler 값. */
export type MovementHandler = 'return_square' | 'prepare' | 'special'

/** 눌러·밀어 — 첫 인자를 target·ordinal로 싣는다. 서수가 범위 밖이면 로컬 거부. */
function interpretPush(parsed: ParsedCommandLine): CommandLineInterpretation {
  const [first] = parsed.args
  if (first === undefined) return command({ type: 'world:push' })
  const nameForm = toArgNameForm(first)
  if (nameForm === null) return reject(MOVEMENT_LOCAL_REJECT.pushNotFound)
  return command({ type: 'world:push', ...nameForm })
}

/** 이동 확장 동사의 인자를 world:recall·world:prepare·world:push 명령 또는 원문 거부 문구로 푼다. */
export function interpretMovementCommand(
  handler: MovementHandler,
  parsed: ParsedCommandLine,
): CommandLineInterpretation {
  switch (handler) {
    case 'return_square':
      return command({ type: 'world:recall' })
    case 'prepare':
      return command({ type: 'world:prepare' })
    case 'special':
      return interpretPush(parsed)
  }
}
