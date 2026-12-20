// 감정표현 동사의 입력란 해석(social-actions-and-world-notices 스펙 §3.4·D9).
// - verb는 오라클 표의 정규 동사다(`웃`을 치면 `웃어`). 원본 action이 process_cmd와 같은 해석으로 항목을 다시 고른다.
// - 대상 질의·서수는 토크나이저 첫 인자(소문자화된 parse 결과, 원본 str[1])에서, 부사는 동사 앞 원문(head, 원본 fullstr)에서 얻는다.
// - 상한을 넘는 대상 단어는 어떤 대상과도 맞지 않아 서버 결과(무대상, 부사 = 줄 전체)가 같으므로 빼고 보낸다.
//   서수가 1 미만이어도 맞는 대상이 없어 같은 이유로 뺀다(계획 "스펙과 다르게 정한 점" 6).
// - 본문(head)이 상한을 넘으면 자르지 않고 송신 없이 "너무 깁니다."로 거부한다(첫 토픽 D20과 같은 규칙).
// - 상한은 shared 와이어 스키마의 필드 스키마로 판정해 서버와 같은 기준을 쓴다.

import { chatActionCommandSchema, socialActionSchema, type SocialActionVerb } from 'shared/protocol'

import { CHAT_LOCAL_REJECT } from './interpretChatCommand.js'
import type { ParsedCommandLine } from './tokenizeCommandLine.js'
import { command, reject, type CommandLineInterpretation } from './types.js'

const TARGET_SCHEMA = chatActionCommandSchema.shape.target
const ORDINAL_SCHEMA = chatActionCommandSchema.shape.ordinal
const TEXT_SCHEMA = chatActionCommandSchema.shape.text

/** chat:action의 대상 질의·서수 필드. */
type TargetFields = { target?: string; ordinal?: number }

/** 첫 인자에서 대상 질의·서수를 고른다. 상한 초과 대상·1 미만 서수면 둘 다 뺀다. 서수 1은 생략한다. */
function targetFields(parsed: ParsedCommandLine): TargetFields {
  const first = parsed.args[0]
  if (first === undefined) return {}
  if (!TARGET_SCHEMA.safeParse(first.word).success) return {}
  if (!ORDINAL_SCHEMA.safeParse(first.ordinal).success) return {}
  return first.ordinal === 1
    ? { target: first.word }
    : { target: first.word, ordinal: first.ordinal }
}

/** 감정표현 동사 하나를 정규 동사·토크나이저 결과·동사 앞 원문으로 해석한다. 던지지 않는다. */
export function interpretSocialAction(
  verb: SocialActionVerb,
  parsed: ParsedCommandLine,
  head: string,
): CommandLineInterpretation {
  if (head === '')
    return command(chatActionCommandSchema.parse({ type: 'chat:action', action: verb }))
  if (!TEXT_SCHEMA.safeParse(head).success) return reject(CHAT_LOCAL_REJECT.tooLong)
  return command(
    chatActionCommandSchema.parse({
      type: 'chat:action',
      action: verb,
      ...targetFields(parsed),
      text: head,
    }),
  )
}

/** 표의 정규 동사를 감정표현 허용 목록으로 좁혀 해석한다. 목록 밖이면 passthrough다(해석 진입점이 쓴다). */
export function interpretSocialVerb(
  verb: string,
  parsed: ParsedCommandLine,
  head: string,
): CommandLineInterpretation {
  const action = socialActionSchema.safeParse(verb)
  return action.success ? interpretSocialAction(action.data, parsed, head) : { kind: 'passthrough' }
}
