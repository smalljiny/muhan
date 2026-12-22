// 패거리 일곱 동사(패거리가입·가입허가·패거리탈퇴·패거리추방·패거리누구·패거리원·모든패거리)의 입력란
// 해석(family-guild-membership 스펙 §3.7). 원본은 command11.c:494-865와 command12.c:151-336이다.
// - 소속·두목·대상 판정은 모두 서버가 맡는다. 인자 없는 허가·추방도 보낸다 — 두목 판정(A1·X1)이 대상
//   없음(A2·X2)보다 먼저다.
// - 대상은 첫 인자의 단어만 읽는다(원본 str[1]). 서수는 버린다.
// - 로컬 거부는 와이어 이름 상한을 넘는 대상뿐이다. 그런 사람은 없으므로 서버의 대상 없음 문구를 쓴다.

import { FAMILY_TEXT, familyApproveCommandSchema } from 'shared/protocol'

import type { ParsedCommandLine } from './tokenizeCommandLine.js'
import { command, reject, type CommandLineInterpretation } from './types.js'

/** 패거리 동사의 오라클 함수 이름. */
const FAMILY_HANDLERS = [
  'family',
  'boss_family',
  'out_family',
  'fm_out',
  'family_who',
  'family_member',
  'list_family',
] as const
export type FamilyHandler = (typeof FAMILY_HANDLERS)[number]

/** 동사 해석이 고른 함수 이름이 이 모듈의 것인지. */
export function isFamilyHandler(name: string | null): name is FamilyHandler {
  return FAMILY_HANDLERS.some((handler) => handler === name)
}

/** 클라이언트에서 끝나는 패거리 거부의 문구. */
export const FAMILY_LOCAL_REJECT = {
  approve: FAMILY_TEXT.targetNotOnline,
  expel: FAMILY_TEXT.expelNoSuchUser,
  who: FAMILY_TEXT.targetNotOnline,
} as const

// 상한 판정용 필드 스키마 — 이름 상한의 단일 출처는 shared 와이어 스키마다.
const TARGET_SCHEMA = familyApproveCommandSchema.shape.target

function isTooLong(target: string): boolean {
  return !TARGET_SCHEMA.safeParse(target).success
}

/** 패거리누구 — 인자가 정확히 하나일 때만 그 사람을 묻는다(command11.c:793). */
function interpretWho({ args }: ParsedCommandLine): CommandLineInterpretation {
  const [first] = args
  if (first === undefined || args.length > 1) return command({ type: 'family:who' })
  if (isTooLong(first.word)) return reject(FAMILY_LOCAL_REJECT.who)
  return command({ type: 'family:who', target: first.word })
}

/** 패거리 동사 한 줄을 와이어 명령 또는 원문 거부로 푼다. 던지지 않는다. */
export function interpretFamilyCommand(
  handler: FamilyHandler,
  parsed: ParsedCommandLine,
): CommandLineInterpretation {
  const target = parsed.args[0]?.word ?? ''
  switch (handler) {
    case 'family':
      return command({ type: 'family:joinOpen' })
    case 'boss_family':
      if (isTooLong(target)) return reject(FAMILY_LOCAL_REJECT.approve)
      return command({ type: 'family:approve', target })
    case 'out_family':
      return command({ type: 'family:leaveOpen' })
    case 'fm_out':
      if (isTooLong(target)) return reject(FAMILY_LOCAL_REJECT.expel)
      return command({ type: 'family:expel', target })
    case 'family_who':
      return interpretWho(parsed)
    case 'family_member':
      return command({ type: 'family:members' })
    case 'list_family':
      return command({ type: 'family:list' })
  }
}
