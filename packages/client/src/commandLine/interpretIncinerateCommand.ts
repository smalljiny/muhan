// 오라클 burn(command2.c:1692-1754)의 입력란 인자 해석(item-burn-appraise 스펙 §3.4·D12). 태워·소각 공용.
// SOV — 마지막 단어가 동사이고 첫 인자(원본 str[1])만 toArgNameForm(32자 절단·서수 1 생략)으로 접는다.
// 둘째 이후 인자와 동사 값은 버린다. 원본에 전체 지목이 없어 `모두`·`모든X`도 이름으로 보낸다.
// 인자 없음과 와이어가 받지 못하는 서수(0·음수·100 이상)만 원본 문구로 로컬 거부한다 — 원본은 서수 실패를
// 대기·은신 해제 뒤에 내지만 로컬 거부는 그 단계를 건너뛴다(스펙 §3.7).

import { toArgNameForm } from './argForms.js'
import type { ParsedCommandLine } from './tokenizeCommandLine.js'
import { command, reject, type CommandLineInterpretation } from './types.js'

/** 클라이언트에서 끝나는 태워 거부의 원본 문구(스펙 §3.4). */
export const INCINERATE_LOCAL_REJECT = {
  // command2.c:1704
  noTarget: '무엇을 태우시려구요?',
  // command2.c:1721
  notCarried: '당신은 그런것을 갖고 있지 않습니다.',
} as const

/** 태워·소각 동사의 인자를 `item:incinerate` 또는 원본 거부 문구로 푼다. */
export function interpretIncinerateCommand(parsed: ParsedCommandLine): CommandLineInterpretation {
  const [first] = parsed.args
  if (!first) return reject(INCINERATE_LOCAL_REJECT.noTarget)
  const item = toArgNameForm(first)
  if (!item) return reject(INCINERATE_LOCAL_REJECT.notCarried)
  return command({ type: 'item:incinerate', ...item })
}
