// 이동 확장 명령(귀환·경계·눌러, movement-command-extensions D13·D14)의 입력란 인자 해석.
// - 귀환(return_square)·경계(prepare)는 인자를 받지 않는다 — 입력된 인자는 버린다.
// - 눌러·밀어(special)는 첫 인자(str[1])가 지목 물건이다. 인자가 없으면 target 없이 보내 서버가
//   "무얼 누릅니까?"를 돌려주게 하고, 셋째 이후 인자는 버린다.
//
// 와이어가 받지 못하는 서수(0·음수·100 이상)는 보내지 않고 지목 실패 원문으로 로컬 거부한다
// (#264 D6·#272 P6 선례, 스펙 D14).
//
// 이동(move, command-line-core-verbs D3)은 고른 표 항목이 아니라 입력한 동사 문자열 그대로(command2.c:302)를
// command2.c:338-345 순서로 정규화해 world:move로 보낸다. 대각 줄임(ㅂㄷ 등)은 원본에서 정규화가 주석
// 처리돼(command2.c:328-337) 그대로 남는다. 인자는 버리고 로컬 거부는 없다 — 출구·전투 판정은 서버가 한다.
//
// 가·들어가(go, exit-prefix-go-command D11)는 첫 인자(str[1]·val[1])를 world:go의 출구 이름 접두·서수로 싣는다.
// 인자가 없으면 그대로 보내 서버가 원문으로 거부하고, 와이어 밖 서수만 "그런 출구는 없습니다."로 로컬 거부한다.
// 방향어 정규화는 하지 않는다(원본 go는 str[1]을 그대로 find_ext에 넘긴다).

import { toArgNameForm } from './argForms.js'
import type { ParsedCommandLine } from './tokenizeCommandLine.js'
import { command, reject, type CommandLineInterpretation } from './types.js'

/** 클라이언트에서 끝나는 눌러(special1.c 지목 실패)·가(command6.c 출구 없음) 거부의 원문. */
export const MOVEMENT_LOCAL_REJECT = {
  pushNotFound: '그같은 물건이 없습니다.',
  goExitNotFound: '그런 출구는 없습니다.', // command6.c:103
} as const

/** 이동 확장 동사의 오라클 함수 이름 — 동사 표(oracleVerbTable)의 handler 값. */
export type MovementHandler = 'return_square' | 'prepare' | 'special' | 'move' | 'go'

/**
 * 원본 move의 방향 정규화(command2.c:338-345). 숫자는 첫 글자(str[0]==), 자모·PUA·나가는 정확 일치(strcmp),
 * 그 밖은 그대로. PUA 항목은 oracleVerbTable과 같은 코드 포인트로 적는다.
 */
export function normalizeMove(verb: string): string {
  const first = verb[0]
  if (first === '2' || verb === '\uE9A5＂' || verb === 'ㄴ') return '남' // command2.c:338 원본 바이트 c9 a5 a3 a2
  if (first === '4' || verb === '\uE9AC＂' || verb === 'ㅅ') return '서' // command2.c:339 원본 바이트 c9 ac a3 a2
  if (first === '6' || verb === '\uE9A6＂' || verb === 'ㄷ') return '동' // command2.c:340 원본 바이트 c9 a6 a3 a2
  if (first === '8' || verb === '\uE9AA＂' || verb === 'ㅂ') return '북' // command2.c:341 원본 바이트 c9 aa a3 a2
  if (first === '3' || verb === '\uE9A9＂' || verb === 'ㅁ') return '밑' // command2.c:342 원본 바이트 c9 a9 a3 a2
  if (first === '9' || verb === '\uE9AE＂' || verb === 'ㅇ') return '위' // command2.c:343 원본 바이트 c9 ae a3 a2
  if (verb === '나가') return '밖' // command2.c:344
  return verb // command2.c:345
}

/** 눌러·밀어 — 첫 인자를 target·ordinal로 싣는다. 서수가 범위 밖이면 로컬 거부. */
function interpretPush(parsed: ParsedCommandLine): CommandLineInterpretation {
  const [first] = parsed.args
  if (first === undefined) return command({ type: 'world:push' })
  const nameForm = toArgNameForm(first)
  if (nameForm === null) return reject(MOVEMENT_LOCAL_REJECT.pushNotFound)
  return command({ type: 'world:push', ...nameForm })
}

/** 가·들어가 — 첫 인자를 exit·exitOrdinal로 싣는다. 서수가 범위 밖이면 로컬 거부. */
function interpretGo(parsed: ParsedCommandLine): CommandLineInterpretation {
  const [first] = parsed.args
  if (first === undefined) return command({ type: 'world:go' })
  const nameForm = toArgNameForm(first)
  if (nameForm === null) return reject(MOVEMENT_LOCAL_REJECT.goExitNotFound)
  const { target, ordinal } = nameForm
  return command({
    type: 'world:go',
    exit: target,
    ...(ordinal === undefined ? {} : { exitOrdinal: ordinal }),
  })
}

/** 이동 확장 동사의 인자를 world:recall·world:prepare·world:push·world:move·world:go 명령 또는 원문 거부 문구로 푼다. */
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
    case 'move':
      return command({ type: 'world:move', direction: normalizeMove(parsed.verb) })
    case 'go':
      return interpretGo(parsed)
  }
}
