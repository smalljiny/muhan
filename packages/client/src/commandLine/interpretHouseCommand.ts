// 초대의 입력란 해석(private-house-invite 스펙 §3.4). 원본은 invite(command12.c:337-428)다.
// - 인자가 정확히 하나일 때만 이름이고, 없거나 둘 이상이면 명단 보기다(원본 cmnd->num != 2).
//   서수는 원본도 num에 세지 않는다(command1.c:555-567).
// - 권한·방 판정이 이름 판정보다 먼저라 서버가 원본 순서로 판정한다. 로컬 거부는 와이어 상한 초과뿐이다.

import { HOUSE_TEXT, houseInviteCommandSchema } from 'shared/protocol'

import type { ParsedCommandLine } from './tokenizeCommandLine.js'
import { command, reject, type CommandLineInterpretation } from './types.js'

// 상한 판정용 필드 스키마 — 상한의 단일 출처는 shared 와이어 스키마다.
const TARGET_SCHEMA = houseInviteCommandSchema.shape.target

/** 초대 한 줄을 와이어 명령 또는 로컬 거부로 푼다. */
export function interpretHouseCommand(parsed: ParsedCommandLine): CommandLineInterpretation {
  const [first, ...rest] = parsed.args
  const target = first !== undefined && rest.length === 0 ? first.word : ''
  if (!TARGET_SCHEMA.safeParse(target).success) return reject(HOUSE_TEXT.badName)
  return command({ type: 'house:invite', target })
}
