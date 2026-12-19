// 오라클 가르쳐(teach, magic1.c:125-249)의 입력란 인자 해석(teach-command 스펙 §3.3).
// 토크나이저가 마지막 단어를 동사로 보므로 실제 입력은 `<대상>[ 서수] <주문명> 가르쳐`다.
// 첫 인자(str[1])는 같은 방 사람 지목, 둘째 인자(str[2])는 주문명이다. 원본은 str[2]만 strcmp·strncmp로
// 비교하므로 주문명 뒤 숫자(주문 인자의 서수)와 셋째 이후 인자는 버린다. 실명·침묵·클래스·대상·주문명·지식·
// 전수등급 판정은 전부 서버가 맡는다.
//
// 로컬 거부는 둘뿐이다.
// - 인자 둘 미만(원본 `cmnd->num < 3`, :136-139) — 서버 판정 전 입력 형태 검사라 클라에서 끝낸다(D9).
// - 대상 서수가 와이어 범위 밖 — 원본 find_crt는 서수 0·음수·초과에서 대상을 찾지 못해 대상 없음 문구(:163)를
//   낸다. 와이어가 받지 못하는 서수는 보내지 않는다(interpretItemUseCommand 선례). 원본은 이 판정보다
//   실명·침묵·클래스 거부가 앞서므로, 그 상태의 시전자에게는 원본과 다른 문구가 보이는 차이가 있다.

import { toArgNameForm, truncateTarget } from './argForms.js'
import type { ParsedCommandLine } from './tokenizeCommandLine.js'
import { command, reject, type CommandLineInterpretation } from './types.js'

/** 클라이언트에서 끝나는 전수 거부의 원문(앞뒤 `\n`만 뺀다). */
export const TEACH_LOCAL_REJECT = {
  missingArgs: '누구에게 비법을 전수시키실겁니까?',
  targetNotFound: '그런 사람은 존재하지 않습니다.',
} as const

/** 가르쳐 인자를 progress:teach 명령 또는 원문 거부 문구로 푼다. 동사 값(verbValue)은 쓰지 않는다. */
export function interpretTeachCommand(parsed: ParsedCommandLine): CommandLineInterpretation {
  const [first, second] = parsed.args
  if (first === undefined || second === undefined) return reject(TEACH_LOCAL_REJECT.missingArgs)
  const target = toArgNameForm(first)
  if (target === null) return reject(TEACH_LOCAL_REJECT.targetNotFound)
  return command({ type: 'progress:teach', ...target, spell: truncateTarget(second.word) })
}
