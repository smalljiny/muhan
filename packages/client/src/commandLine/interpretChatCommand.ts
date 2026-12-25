// 채팅 동사(잡담·잡·환호·외쳐·표현·얘기·이야기·대답·/·듣기거부)의 입력란 해석(chat-channels-and-tell §3.11·D20·G6).
// - 자유 텍스트 동사는 토크나이저 결과를 쓰지 않는다. 원본 process_cmd는 동사만 해석하고 각 함수가
//   fullstr(원문)을 읽으므로, 해석 진입점이 동사 앞 원문(head)을 그대로 넘긴다 — 대소문자·숫자·기호와
//   단어 수를 잃지 않는다.
// - 얘기·이야기(sendman)는 head의 첫 단어가 대상, 나머지가 본문이다. 대답(resend)은 head 전체가 본문이다.
// - 빈 본문·대상 없음은 원본 문구로, 상한을 넘는 본문·대상은 자르지 않고 송신 없이 거부한다.
//   상한은 shared 스키마로 판정해 서버와 같은 기준(zod max — UTF-16 길이가 넘으면 코드 포인트로 다시 센다)을 쓴다.
// - 말하기(말·"·'·말하기 줄)는 해석 진입점이 본문을 골라 interpretSayCommand로 넘긴다.
// - 듣기거부(ignore)는 토크나이저 경로다. 첫 인자가 있으면 대상 토글, 없으면 목록 요청이다.

import {
  chatGlobalCommandSchema,
  chatIgnoreCommandSchema,
  chatMessageCommandSchema,
  chatTellCommandSchema,
} from 'shared/protocol'

import type { ParsedCommandLine } from './tokenizeCommandLine.js'
import { command, reject, type CommandLineInterpretation } from './types.js'

/** 원문 갈래로 해석하는 채팅 동사의 오라클 함수 이름 — 동사 표(oracleVerbTable)의 handler 값. */
export type ChatHandler = 'broadsend' | 'broadsend2' | 'yell' | 'emote' | 'sendman' | 'resend'

const CHAT_HANDLERS: ReadonlySet<string> = new Set<ChatHandler>([
  'broadsend',
  'broadsend2',
  'yell',
  'emote',
  'sendman',
  'resend',
])

/** handler 이름이 원문 갈래로 보낼 채팅 동사인지. */
export function isChatHandler(name: string | null): name is ChatHandler {
  return name !== null && CHAT_HANDLERS.has(name)
}

/** 클라이언트에서 끝나는 채팅 거부의 문구(원본 빈 본문·대상 없음 문구, 상한 초과). */
export const CHAT_LOCAL_REJECT = {
  globalEmpty: '무슨 말을 하시려구요?',
  yellEmpty: '무슨말을 외치려구요?',
  poseEmpty: '무슨말을 표현하시려구요?',
  tellEmpty: '무슨 말을 전하시려구요?',
  tellNoTarget: '누구에게 말을 전하시려구요?',
  tooLong: '너무 깁니다.',
  // command2.c:664
  sayEmpty: '뭘 말하고 싶으세요?',
} as const

// 상한 판정용 필드 스키마 — 본문·대상 이름의 단일 출처는 shared 와이어 스키마다.
const TEXT_SCHEMA = chatGlobalCommandSchema.shape.text
const TARGET_SCHEMA = chatTellCommandSchema.shape.target
const IGNORE_TARGET_SCHEMA = chatIgnoreCommandSchema.shape.target
const SAY_TEXT_SCHEMA = chatMessageCommandSchema.shape.text

/** 본문이 비었으면 빈 본문 문구, 상한을 넘으면 너무 깁니다, 통과하면 null. */
function textProblem(text: string, emptyMessage: string): CommandLineInterpretation | null {
  if (text === '') return reject(emptyMessage)
  return TEXT_SCHEMA.safeParse(text).success ? null : reject(CHAT_LOCAL_REJECT.tooLong)
}

/** 얘기·이야기 — head의 첫 단어가 대상, 그 뒤(앞뒤 공백 제거)가 본문이다. */
function interpretTell(head: string): CommandLineInterpretation {
  if (head === '') return reject(CHAT_LOCAL_REJECT.tellNoTarget)
  const firstSpace = head.indexOf(' ')
  const target = firstSpace < 0 ? head : head.slice(0, firstSpace)
  const text = firstSpace < 0 ? '' : head.slice(firstSpace + 1).trim()
  const problem = textProblem(text, CHAT_LOCAL_REJECT.tellEmpty)
  if (problem) return problem
  if (!TARGET_SCHEMA.safeParse(target).success) return reject(CHAT_LOCAL_REJECT.tooLong)
  return command({ type: 'chat:tell', target, text })
}

/** 채팅 동사 하나를 head(동사 앞 원문, 앞뒤 공백 제거)로 해석한다. 던지지 않는다. */
export function interpretChatCommand(
  handler: ChatHandler,
  head: string,
): CommandLineInterpretation {
  switch (handler) {
    case 'broadsend':
    case 'broadsend2': {
      const channel = handler === 'broadsend' ? 'broadcast' : 'cheer'
      return (
        textProblem(head, CHAT_LOCAL_REJECT.globalEmpty) ??
        command({ type: 'chat:global', channel, text: head })
      )
    }
    case 'yell':
      return (
        textProblem(head, CHAT_LOCAL_REJECT.yellEmpty) ??
        command({ type: 'chat:message', channel: 'yell', text: head })
      )
    case 'emote':
      return (
        textProblem(head, CHAT_LOCAL_REJECT.poseEmpty) ??
        command({ type: 'chat:message', channel: 'pose', text: head })
      )
    case 'sendman':
      return interpretTell(head)
    case 'resend':
      return (
        textProblem(head, CHAT_LOCAL_REJECT.tellEmpty) ??
        command({ type: 'chat:reply', text: head })
      )
  }
}

/** 듣기거부 — 첫 인자가 있으면 대상 토글, 없으면 목록 요청. 대상이 상한을 넘으면 송신하지 않는다. */
export function interpretIgnoreCommand(parsed: ParsedCommandLine): CommandLineInterpretation {
  const target = parsed.args[0]?.word
  if (target === undefined) return command({ type: 'chat:ignore' })
  if (!IGNORE_TARGET_SCHEMA.safeParse(target).success) return reject(CHAT_LOCAL_REJECT.tooLong)
  return command({ type: 'chat:ignore', target })
}

/** 방 말하기 — 진입점이 고른 본문(말하기 줄은 trim한 줄, 동사 줄은 동사 앞 원문). 던지지 않는다. */
export function interpretSayCommand(text: string): CommandLineInterpretation {
  if (text === '') return reject(CHAT_LOCAL_REJECT.sayEmpty)
  if (!SAY_TEXT_SCHEMA.safeParse(text).success) return reject(CHAT_LOCAL_REJECT.tooLong)
  return command({ type: 'chat:message', channel: 'say', text })
}
