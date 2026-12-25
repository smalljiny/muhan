// 패거리 일곱 동사(패거리가입·가입허가·패거리탈퇴·패거리추방·패거리누구·패거리원·모든패거리)의 입력란
// 해석(family-guild-membership 스펙 §3.7). 원본은 command11.c:494-865와 command12.c:151-336이다.
// - 소속·두목·대상 판정은 모두 서버가 맡는다. 인자 없는 허가·추방도 보낸다 — 두목 판정(A1·X1)이 대상
//   없음(A2·X2)보다 먼저다.
// - 대상은 첫 인자의 단어만 읽는다(원본 str[1]). 서수는 버린다.
// - 로컬 거부는 와이어 이름 상한을 넘는 대상뿐이다. 그런 사람은 없으므로 서버의 대상 없음 문구를 쓴다.
//
// 패거리말·패거리공지(family-talk-news 스펙 §3.6·D8) — 원본은 command11.c:729-771과 post.c:287-347이다.
// - 소속 판정(W1·N1)이 먼저라 빈 말과 잘못된 옵션도 보낸다. 로컬 거부는 본문 상한 초과뿐이다.
// - 패거리말은 원문 본문이 필요해 해석 진입점이 동사 앞 원문을 넘긴다.
//
// 선전포고(family-war 스펙 §3.2) — 원본은 special1.c:178-256이다.
// - 두목 판정(W1)이 대상 없음(W2)보다 먼저라 빈 대상도 보낸다. 로컬 거부는 이름 상한 초과뿐이다.

import { FAMILY_TEXT, familyApproveCommandSchema, familySayCommandSchema } from 'shared/protocol'

import { CHAT_LOCAL_REJECT } from './interpretChatCommand.js'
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
  'family_news',
  'call_war',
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
  war: FAMILY_TEXT.warNoSuchFamily,
} as const

// 상한 판정용 필드 스키마 — 이름 상한의 단일 출처는 shared 와이어 스키마다.
const TARGET_SCHEMA = familyApproveCommandSchema.shape.target
const SAY_TEXT_SCHEMA = familySayCommandSchema.shape.text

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

/** 패거리공지 — 인자가 정확히 하나일 때만 첫 글자로 쓰기·지우기를 가른다(post.c:313-335). */
function interpretNews({ args }: ParsedCommandLine): CommandLineInterpretation {
  const [first] = args
  if (first === undefined || args.length > 1)
    return command({ type: 'family:news', action: 'read' })
  // 토크나이저가 ASCII를 이미 소문자로 바꿨다.
  if (first.word.startsWith('a')) return command({ type: 'family:news', action: 'write' })
  if (first.word.startsWith('d')) return command({ type: 'family:news', action: 'delete' })
  return command({ type: 'family:news', action: 'invalid' })
}

/** 선전포고 — 인자가 정확히 하나일 때만 그 패거리를 싣고, 아니면 빈 대상을 보낸다(special1.c:196). */
function interpretWar({ args }: ParsedCommandLine): CommandLineInterpretation {
  const target = args.length === 1 ? (args[0]?.word ?? '') : ''
  if (isTooLong(target)) return reject(FAMILY_LOCAL_REJECT.war)
  return command({ type: 'family:war', target })
}

/** 패거리말 — head는 동사 앞 원문(앞뒤 공백 제거)이다. 상한을 넘으면 자르지 않고 거부한다. */
export function interpretFamilySay(head: string): CommandLineInterpretation {
  if (!SAY_TEXT_SCHEMA.safeParse(head).success) return reject(CHAT_LOCAL_REJECT.tooLong)
  return command({ type: 'family:say', text: head })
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
    case 'family_news':
      return interpretNews(parsed)
    case 'call_war':
      return interpretWar(parsed)
  }
}
