// 계정·환경 명령(끝·저장·설정·해제·암호·목매달기, account-environment-commands D6·D11·D16)의 입력란 인자 해석.
// - 끝(quit)·저장(savegame)은 인자를 받지 않는다 — 입력된 인자는 버린다.
// - 설정(set)은 첫 인자(str[1])가 설정 키다. 키가 없거나 미지정이면 option 없이 보내 서버가 설정 목록을
//   돌려주게 한다(D6). 도망수치 값은 첫 인자의 서수다(OQ4) — 1(숫자 없음 포함)이면 value를 생략하고
//   (원본 `val == 1 → 10`과 동치), int32 범위면 그 값을 싣고, 그 밖은 폼과 같은 문구로 로컬 거부한다.
// - 해제(clear)는 세 키만 보내고, 무인자·미지정 키는 상태를 보지 않는 원본 고정 문구로 로컬 거부한다(D6).
// - 암호(passwd)·목매달기(ply_suicide)는 송신하지 않고 계정·캐릭터 선택 화면으로 안내한다(D11·OQ3).

import { setOptionCommandSchema, type ClientCommand } from 'shared/protocol'

import { isDefaultOrdinal } from './argForms.js'
import type { ParsedCommandLine } from './tokenizeCommandLine.js'
import { command, reject, type CommandLineInterpretation } from './types.js'

/** 클라이언트에서 끝나는 계정 명령 거부의 문구(D6 원본 고정 문구, OQ3 안내, OQ4 정수 입력). */
export const ACCOUNT_LOCAL_REJECT = {
  clearHelp: '[해제 도움말]이라고 치시면 모든 설정사항들을 볼 수 있습니다.',
  clearUnknown: '잘못 지정되었습니다.',
  enterInteger: '정수를 입력하세요.',
  passwdGuide: '암호가 변경되지 않았습니다. 암호는 로그인 계정에서 바꾸십시요.',
  suicideGuide: '삭제되지 않았습니다. 캐릭터 삭제는 캐릭터 선택 화면에서 하십시요.',
} as const

/** 계정 동사의 오라클 함수 이름 — 동사 표(oracleVerbTable)의 handler 값. */
export type AccountHandler = 'quit' | 'savegame' | 'set' | 'clear' | 'passwd' | 'ply_suicide'

/** 설정 키 — 와이어 해제 명령의 option(shared optionKeySchema가 단일 출처). */
type OptionKey = Extract<ClientCommand, { type: 'character:clearOption' }>['option']

/** 입력 단어 → 설정 키. 동적 키 조회라 Map으로 두어 프로토타입 키에 걸리지 않게 한다. */
const OPTION_KEYS: ReadonlyMap<string, OptionKey> = new Map<string, OptionKey>([
  ['도망수치', 'wimpy'],
  ['패거리귀환', 'familyRecall'],
  ['수동공격', 'manualAttack'],
])

/** setOption value 스키마 — 와이어 int32 범위(#198 D9)의 단일 출처. 안전 정수가 아니거나 ±Infinity면 실패한다. */
const WIMPY_VALUE_SCHEMA = setOptionCommandSchema.shape.value

function optionKeyOf(parsed: ParsedCommandLine): OptionKey | undefined {
  const word = parsed.args[0]?.word
  return word === undefined ? undefined : OPTION_KEYS.get(word)
}

/** 도망수치 — 서수를 value로. 1(원본 인자 없음 val = 1)이면 생략, int32 밖·±Infinity는 로컬 거부. */
function interpretWimpy(ordinal: number): CommandLineInterpretation {
  if (isDefaultOrdinal(ordinal)) return command({ type: 'character:setOption', option: 'wimpy' })
  if (!WIMPY_VALUE_SCHEMA.safeParse(ordinal).success) {
    return reject(ACCOUNT_LOCAL_REJECT.enterInteger)
  }
  return command({ type: 'character:setOption', option: 'wimpy', value: ordinal })
}

/** 설정 — 키가 없거나 미지정이면 목록 요청, 도망수치만 value를 싣는다. */
function interpretSet(parsed: ParsedCommandLine): CommandLineInterpretation {
  const option = optionKeyOf(parsed)
  if (option === undefined) return command({ type: 'character:setOption' })
  // optionKeyOf가 키를 찾았으면 args[0]이 있다.
  if (option === 'wimpy') return interpretWimpy(parsed.args[0]!.ordinal)
  return command({ type: 'character:setOption', option })
}

/** 해제 — 무인자는 도움말, 미지정 키는 잘못 지정 문구로 로컬 거부한다. */
function interpretClear(parsed: ParsedCommandLine): CommandLineInterpretation {
  if (parsed.args.length === 0) return reject(ACCOUNT_LOCAL_REJECT.clearHelp)
  const option = optionKeyOf(parsed)
  if (option === undefined) return reject(ACCOUNT_LOCAL_REJECT.clearUnknown)
  return command({ type: 'character:clearOption', option })
}

/** 계정 동사의 인자를 와이어 명령 또는 로컬 거부 문구로 푼다. */
export function interpretAccountCommand(
  handler: AccountHandler,
  parsed: ParsedCommandLine,
): CommandLineInterpretation {
  switch (handler) {
    case 'quit':
      return command({ type: 'session:quit' })
    case 'savegame':
      return command({ type: 'character:save' })
    case 'set':
      return interpretSet(parsed)
    case 'clear':
      return interpretClear(parsed)
    case 'passwd':
      return reject(ACCOUNT_LOCAL_REJECT.passwdGuide)
    case 'ply_suicide':
      return reject(ACCOUNT_LOCAL_REJECT.suicideGuide)
  }
}
