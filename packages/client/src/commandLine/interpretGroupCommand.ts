// 추종·그룹 동사(따라·내보내·그룹·무리·그룹말·무리말·=)의 입력란 해석(follow-group-commands 스펙 §3.9, D14).
// 원본은 follow·lose·group(command4.c:626-872)과 gtalk(command10.c:244-318)다.
// - 로컬 거부는 인자 없는 따라와 와이어가 받지 못하는 형태(서수 범위 밖, 상한을 넘는 그룹말)뿐이다.
//   관계·침묵 판정은 모두 서버가 맡는다.
// - 따라·내보내는 첫 인자만 읽는다(원본 str[1]). `나`(command4.c:648)도 이름 그대로 보낸다.
// - 그룹말은 원문 본문이 필요해 해석 진입점이 동사 앞 원문을 넘긴다. 원본은 그룹 없음(command10.c:267)을
//   빈 본문(:274)보다 먼저 보므로 빈 본문도 보낸다.

import { GROUP_TEXT, groupSayCommandSchema } from 'shared/protocol'

import { toArgNameForm } from './argForms.js'
import { CHAT_LOCAL_REJECT } from './interpretChatCommand.js'
import type { ParsedCommandLine } from './tokenizeCommandLine.js'
import { command, reject, type CommandLineInterpretation } from './types.js'

export type GroupHandler = 'follow' | 'lose' | 'group'

/** 클라이언트에서 끝나는 추종·그룹 거부의 문구. */
export const GROUP_LOCAL_REJECT = {
  followNoArgs: GROUP_TEXT.followNoArgs,
  followNotHere: GROUP_TEXT.followNotHere,
  loseNotFollower: GROUP_TEXT.loseNotFollower,
  tooLong: CHAT_LOCAL_REJECT.tooLong,
} as const

// 상한 판정용 필드 스키마 — 본문 상한의 단일 출처는 shared 와이어 스키마다.
const SAY_TEXT_SCHEMA = groupSayCommandSchema.shape.text

/** 따라 — 인자 없음(command4.c:643)을 먼저, 서수 범위 밖(:653)을 나중에 본다. */
function interpretFollow(parsed: ParsedCommandLine): CommandLineInterpretation {
  const [first] = parsed.args
  if (!first) return reject(GROUP_LOCAL_REJECT.followNoArgs)
  const nameForm = toArgNameForm(first)
  if (!nameForm) return reject(GROUP_LOCAL_REJECT.followNotHere)
  return command({ type: 'group:follow', ...nameForm })
}

/** 내보내 — 인자가 없으면 내 대장 떠나기(command4.c:738), 있으면 따르는 사람 내보내기다. */
function interpretLose(parsed: ParsedCommandLine): CommandLineInterpretation {
  const [first] = parsed.args
  if (!first) return command({ type: 'group:lose' })
  const nameForm = toArgNameForm(first)
  if (!nameForm) return reject(GROUP_LOCAL_REJECT.loseNotFollower)
  return command({ type: 'group:lose', ...nameForm })
}

/** 따라·내보내·그룹 한 줄을 와이어 명령 또는 원문 거부로 푼다. 그룹은 인자를 보지 않는다. */
export function interpretGroupCommand(
  handler: GroupHandler,
  parsed: ParsedCommandLine,
): CommandLineInterpretation {
  switch (handler) {
    case 'follow':
      return interpretFollow(parsed)
    case 'lose':
      return interpretLose(parsed)
    case 'group':
      return command({ type: 'group:list' })
  }
}

/** 그룹말 — head는 동사 앞 원문(앞뒤 공백 제거)이다. 상한을 넘으면 자르지 않고 거부한다. */
export function interpretGroupSay(head: string): CommandLineInterpretation {
  if (!SAY_TEXT_SCHEMA.safeParse(head).success) return reject(GROUP_LOCAL_REJECT.tooLong)
  return command({ type: 'group:say', text: head })
}
