// 오라클 openexit·closeexit·unlock·lock·picklock(command6.c:365-713)의 입력란 인자 해석(#272 G6·T10.1).
// 첫 인자(str[1])는 출구, 둘째 인자(str[2])는 열쇠다 — 열쇠는 풀어·잠궈만 받고, 그 밖의 동사와 셋째 이후 인자는
// 버린다. 인자가 없으면 빈 출구(exit: '')로 보내 서버가 명령별 "무엇을 …" 원문을 돌려주게 하고, 풀어·잠궈의
// 열쇠 인자가 없으면 key를 싣지 않아 서버가 "뭘 가지고 열려구요?"(:503)·"뭘 가지고 잠구려구요?"(:584)를 낸다.
//
// 와이어가 받지 못하는 서수(0·음수·100 이상)는 보내지 않고 명령별 원문으로 로컬 거부한다(#264 D6 선례, 플랜 P6).
// - 출구 서수: 열어·닫아 :385·:439, 풀어 :493, 잠궈 :574, 따 :667.
// - 열쇠 서수: 풀어 :511, 잠궈 :592.
// 원본과의 차이(R7): 서버는 출구를 찾기 전에 따의 클래스 게이트(:654 "도둑만 자물쇠를 딸 수 있습니다.")를,
// 열쇠를 찾기 전에 풀어·잠궈의 잠김 검사(:498·:579)를 먼저 본다. 로컬 거부는 그 앞 단계를 건너뛰고 지목 실패
// 문구를 낸다.

import type { ClientCommand } from 'shared/protocol'
import { toArgNameForm } from './argForms.js'
import type { ParsedArg, ParsedCommandLine } from './tokenizeCommandLine.js'
import { command, reject, type CommandLineInterpretation } from './types.js'

/** 클라이언트에서 끝나는 문 명령 거부의 원문(command6.c 줄 번호는 위 머리 주석). */
export const DOOR_LOCAL_REJECT = {
  exitNotFound: '그런 출구는 없습니다.',
  unlockNothing: '무엇을 풀고 싶으세요?',
  lockNothing: '무엇을 잠굴려구요?',
  pickNotFound: '그런건 여기 없습니다.',
  unlockKeyMissing: '당신은 그런것을 갖고 있지 않습니다.',
  lockKeyMissing: '당신은 그런것을 가지고 있지 않습니다.',
} as const

/** 문 동사의 오라클 함수 이름 — 동사 표(oracleVerbTable)의 handler 값. */
export type DoorHandler = 'openexit' | 'closeexit' | 'unlock' | 'lock' | 'picklock'

type DoorCommand = Extract<ClientCommand, { type: 'world:door' }>

/** 동사별 와이어 action·출구 지목 실패 문구·열쇠 지목 실패 문구(열쇠를 받지 않으면 null). */
type DoorVerbSpec = {
  readonly action: DoorCommand['action']
  readonly exitNotFound: string
  readonly keyNotFound: string | null
}

// 키가 고정된 handler 리터럴 유니온이라 사용자 입력으로 조회되지 않는다.
const VERB_SPECS: Readonly<Record<DoorHandler, DoorVerbSpec>> = {
  openexit: { action: 'open', exitNotFound: DOOR_LOCAL_REJECT.exitNotFound, keyNotFound: null },
  closeexit: { action: 'close', exitNotFound: DOOR_LOCAL_REJECT.exitNotFound, keyNotFound: null },
  unlock: {
    action: 'unlock',
    exitNotFound: DOOR_LOCAL_REJECT.unlockNothing,
    keyNotFound: DOOR_LOCAL_REJECT.unlockKeyMissing,
  },
  lock: {
    action: 'lock',
    exitNotFound: DOOR_LOCAL_REJECT.lockNothing,
    keyNotFound: DOOR_LOCAL_REJECT.lockKeyMissing,
  },
  picklock: { action: 'pick', exitNotFound: DOOR_LOCAL_REJECT.pickNotFound, keyNotFound: null },
}

type ExitForm = { exit: string; exitOrdinal?: number }
type KeyForm = { key: string; keyOrdinal?: number }

/** 출구 지목 — 서수가 범위 밖이면 null. */
function toExitForm(arg: ParsedArg): ExitForm | null {
  const nameForm = toArgNameForm(arg)
  if (nameForm === null) return null
  return nameForm.ordinal === undefined
    ? { exit: nameForm.target }
    : { exit: nameForm.target, exitOrdinal: nameForm.ordinal }
}

/** 열쇠 지목 — 인자가 없으면 빈 객체, 서수가 범위 밖이면 null. */
function toKeyForm(arg: ParsedArg | undefined): KeyForm | Record<string, never> | null {
  if (arg === undefined) return {}
  const nameForm = toArgNameForm(arg)
  if (nameForm === null) return null
  return nameForm.ordinal === undefined
    ? { key: nameForm.target }
    : { key: nameForm.target, keyOrdinal: nameForm.ordinal }
}

/** 출구를 지목한 명령 — 오라클처럼 출구를 먼저 보고 그다음 열쇠를 본다. */
function interpretTargeted(
  spec: DoorVerbSpec,
  first: ParsedArg,
  second: ParsedArg | undefined,
): CommandLineInterpretation {
  const exit = toExitForm(first)
  if (exit === null) return reject(spec.exitNotFound)
  const base = { type: 'world:door', action: spec.action, ...exit } as const
  if (spec.keyNotFound === null) return command(base)
  const key = toKeyForm(second)
  if (key === null) return reject(spec.keyNotFound)
  return command({ ...base, ...key })
}

/** 문 동사의 인자를 world:door 명령 또는 원문 거부 문구로 푼다. 동사 값(verbValue)은 쓰지 않는다. */
export function interpretDoorCommand(
  handler: DoorHandler,
  parsed: ParsedCommandLine,
): CommandLineInterpretation {
  const spec = VERB_SPECS[handler]
  const [first, second] = parsed.args
  return first
    ? interpretTargeted(spec, first, second)
    : command({ type: 'world:door', action: spec.action, exit: '' })
}
