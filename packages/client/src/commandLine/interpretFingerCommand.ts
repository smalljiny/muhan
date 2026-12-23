// 사용자정보의 입력란 해석(user-finger-lookup 스펙 §3.7, D17). 원본은 `pfinger`(command11.c:394-468)다.
// - 이름은 토크나이저의 첫 인자다. 원본이 str[1]만 읽으므로 서수와 뒤 인자는 버린다.
// - 인자가 없으면 빈 이름으로 보내 서버가 원문으로 거부한다(command11.c:405-408).
// - 로컬 거부는 있을 수 없는 이름(금지 문자뿐이거나 상한 초과) 하나다.

import { CHARACTER_NAME_MAX, FINGER_TEXT, stripForbiddenNameChars } from 'shared/protocol'

import type { ParsedCommandLine } from './tokenizeCommandLine.js'
import { command, reject, type CommandLineInterpretation } from './types.js'

/** 사용자정보 한 줄을 와이어 명령 또는 원문 거부로 푼다. */
export function interpretFingerCommand(parsed: ParsedCommandLine): CommandLineInterpretation {
  const [first] = parsed.args
  if (first === undefined) return command({ type: 'finger:lookup', name: '' })
  const name = stripForbiddenNameChars(first.word)
  if (name === '' || name.length > CHARACTER_NAME_MAX) return reject(FINGER_TEXT.noSuchUser)
  return command({ type: 'finger:lookup', name })
}
