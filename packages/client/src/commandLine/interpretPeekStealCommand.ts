// 오라클 peek(command4.c:940-1028)·steal(command6.c:723-884)의 입력란 해석(기준 문서 엿봐·훔쳐 입력란·표시·PS10).
// SOV — `주정뱅이 엿봐`는 대상 하나, `소주 주정뱅이 훔쳐`는 물건·대상 순서다. 남는 인자는 버린다.
// 로컬 거부는 원본에서 직업 검사보다 앞서는 인자 부족과 와이어가 받지 못하는 서수뿐이다.
// 원본에 전체 지목이 없어 `모두`·`모든X`도 이름으로 보낸다.

import { toArgNameForm } from './argForms.js'
import type { ParsedCommandLine } from './tokenizeCommandLine.js'
import { command, reject, type CommandLineInterpretation } from './types.js'

export type PeekStealHandler = 'peek' | 'steal'

/** 클라이언트에서 끝나는 엿봐·훔쳐 거부의 원본 문구(기준 문서 엿봐·훔쳐 입력란·표시). */
export const PEEK_STEAL_LOCAL_REJECT = {
  peekNoTarget: '누구의 소지품을 보려구요?',
  peekNoSuchPerson: '그런 사람 없어요!',
  stealNoItem: '무엇을 훔치려구요?',
  stealNoVictim: '누구한테서 훔치려구요?',
  // 물건 서수 범위 밖도 이 문구다 — 원본은 대상 대명사 문구지만 클라이언트가 대상을 모른다.
  stealNotHere: '그런건 여기 없습니다.',
} as const

/** 엿봐 — 대상 인자(:954-957)와 대상 서수(:971-980)만 본다. */
function interpretPeek(parsed: ParsedCommandLine): CommandLineInterpretation {
  const [targetArg] = parsed.args
  if (!targetArg) return reject(PEEK_STEAL_LOCAL_REJECT.peekNoTarget)
  const target = toArgNameForm(targetArg)
  if (!target) return reject(PEEK_STEAL_LOCAL_REJECT.peekNoSuchPerson)
  return command({ type: 'world:peek', ...target })
}

/** 훔쳐 — 인자 부족(:737-745), 대상(:772-781)을 먼저, 물건(:819-826)을 나중에 본다. */
function interpretSteal(parsed: ParsedCommandLine): CommandLineInterpretation {
  const [itemArg, victimArg] = parsed.args
  if (!itemArg) return reject(PEEK_STEAL_LOCAL_REJECT.stealNoItem)
  if (!victimArg) return reject(PEEK_STEAL_LOCAL_REJECT.stealNoVictim)
  const victim = toArgNameForm(victimArg)
  const item = toArgNameForm(itemArg)
  if (!victim || !item) return reject(PEEK_STEAL_LOCAL_REJECT.stealNotHere)
  return command({
    type: 'world:steal',
    ...item,
    victim: victim.target,
    ...(victim.ordinal === undefined ? {} : { victimOrdinal: victim.ordinal }),
  })
}

/** 엿봐·훔쳐 동사의 인자를 `world:peek`·`world:steal` 또는 원본 거부 문구로 푼다. */
export function interpretPeekStealCommand(
  handler: PeekStealHandler,
  parsed: ParsedCommandLine,
): CommandLineInterpretation {
  return handler === 'peek' ? interpretPeek(parsed) : interpretSteal(parsed)
}
