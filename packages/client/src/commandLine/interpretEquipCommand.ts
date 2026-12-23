// 오라클 wear·remove_obj·ready·hold·equipment(command3.c)의 인자 해석을 순수 함수로 옮긴다(스펙 §3.4).
// 첫 인자(str[1])만 쓰고 둘째 이후 인자는 버린다. 인자를 32자로 먼저 자른 뒤(#264 D6·D7) `모두`·서수를
// 판정하고, 와이어가 받지 못하는 서수는 보내지 않고 원문 지목 실패 문구로 거부한다. 게이트·저주·실명
// 판정은 전부 서버가 맡는다.

import { withJosa } from 'shared/naming'
import type { ClientCommand } from 'shared/protocol'
import { ALL_WORD, toNameForm, truncateTarget } from './argForms.js'
import type { ParsedArg, ParsedCommandLine } from './tokenizeCommandLine.js'
import { command, reject, type CommandLineInterpretation } from './types.js'

/** 클라이언트에서 끝나는 착용 거부의 고정 원문(command3.c). 착용 지목 실패는 이름 보간 문구다. */
export const EQUIP_LOCAL_REJECT = {
  wearNothing: '뭘 입으실려구요?',
  removeNothing: '뭘 벗고 싶으세요?',
  readyNothing: '무엇을 무장하시려구요?',
  holdNothing: '무엇을 쥐실려구요?',
  removeNotWorn: '당신은 그것을 입고 있지 않습니다.',
  readyNotFound: '당신은 그런 물건을 가지고 있지 않습니다.',
  holdNotFound: '당신은 그런 것을 가지고 있지 않습니다.',
} as const

/** 착용 동사의 오라클 함수 이름 — 동사 표(oracleVerbTable)의 handler 값. */
export type EquipHandler = 'wear' | 'remove_obj' | 'ready' | 'hold' | 'equipment'

type TargetCommandType = 'item:wear' | 'item:remove' | 'item:wield' | 'item:hold'

/** 동사별 와이어 타입·`모두` 명령(입어·벗어만)·거부 문구. */
type EquipVerbSpec = {
  type: TargetCommandType
  allCommand: ClientCommand | null
  nothing: string
  notFound: (name: string) => string
}

/** 착용 지목 실패 문구 — 이름은 와이어 target과 같은 잘린 첫 인자다(command3.c 50-53). */
function wearNotCarried(name: string): string {
  return `당신은 ${withJosa(name, '을/를')} 가지고 있지 않습니다.`
}

// 키가 고정된 handler 리터럴 유니온이라 사용자 입력으로 조회되지 않는다.
const VERB_SPECS: Readonly<Record<Exclude<EquipHandler, 'equipment'>, EquipVerbSpec>> = {
  wear: {
    type: 'item:wear',
    allCommand: { type: 'item:wear', all: true },
    nothing: EQUIP_LOCAL_REJECT.wearNothing,
    notFound: wearNotCarried,
  },
  remove_obj: {
    type: 'item:remove',
    allCommand: { type: 'item:remove', all: true },
    nothing: EQUIP_LOCAL_REJECT.removeNothing,
    notFound: () => EQUIP_LOCAL_REJECT.removeNotWorn,
  },
  ready: {
    type: 'item:wield',
    allCommand: null,
    nothing: EQUIP_LOCAL_REJECT.readyNothing,
    notFound: () => EQUIP_LOCAL_REJECT.readyNotFound,
  },
  hold: {
    type: 'item:hold',
    allCommand: null,
    nothing: EQUIP_LOCAL_REJECT.holdNothing,
    notFound: () => EQUIP_LOCAL_REJECT.holdNotFound,
  },
}

/**
 * 첫 인자 처리 — 자른 이름이 정확히 `모두`이고 동사가 받으면 all만(서수 버림), 서수가 범위 밖이면
 * 지목 실패 문구, 아니면 이름 지목(서수 1 생략).
 */
function interpretFirstArg(spec: EquipVerbSpec, first: ParsedArg): CommandLineInterpretation {
  const name = truncateTarget(first.word)
  if (spec.allCommand && name === ALL_WORD) return command(spec.allCommand)
  const nameForm = toNameForm(name, first.ordinal)
  return nameForm ? command({ type: spec.type, ...nameForm }) : reject(spec.notFound(name))
}

/** 착용 동사의 인자를 와이어 명령 또는 원문 거부 문구로 푼다. 장비 조회는 인자를 보지 않는다. */
export function interpretEquipCommand(
  handler: EquipHandler,
  parsed: ParsedCommandLine,
): CommandLineInterpretation {
  if (handler === 'equipment') return command({ type: 'equipment:list' })
  const spec = VERB_SPECS[handler]
  const [first] = parsed.args
  return first ? interpretFirstArg(spec, first) : reject(spec.nothing)
}
