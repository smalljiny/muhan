// 대기 공유 직업 기술(혈도봉쇄·독살포 — command7.c magic_stop·poison_mon, 방혼술·흡성대법 — magic3.c
// turn·absorb)의 입력란 해석(turn-cooldown-skills D12). interpretMeleeSkillCommand 선례를 따른다 —
// 토크나이저가 마지막 단어를 동사로 보므로 실제 입력은 `<대상>[ 서수] <동사>`이고, 첫 인자(str[1]·val[1])만
// 대상으로 쓰며 둘째 이후 인자는 버린다. 클래스·대기·대상 해석은 전부 서버가 맡는다. handler 값(원본 함수
// 이름)이 그대로 와이어 skill 값이다.
//
// 로컬 거부는 둘뿐이다.
// - 인자 없음(원본 `cmnd->num < 2`) — 기술별 원문. 원본도 인자 검사가 클래스 검사보다 먼저라 순서 차이가 없다.
// - 대상 서수가 와이어 범위 밖 — 원본 find_crt는 서수 0·음수·초과에서 대상을 찾지 못해 네 기술 공통
//   "그런 괴물은 존재하지 않습니다."를 낸다. 와이어가 받지 못하는 서수는 보내지 않는다.

import type { ClientCommand } from 'shared/protocol'

import { toArgNameForm } from './argForms.js'
import type { ParsedCommandLine } from './tokenizeCommandLine.js'
import { command, reject, type CommandLineInterpretation } from './types.js'

/** 대기 공유 직업 기술 키 — 동사 표(oracleVerbTable)의 handler 값이자 와이어 skill 값. */
export type TurnCooldownSkill = Extract<ClientCommand, { type: 'skill:turnCooldown' }>['skill']

/** 인자 없음 거부의 기술별 원문(앞뒤 `\n`만 뺀다). */
export const TURN_COOLDOWN_LOCAL_REJECT: Readonly<Record<TurnCooldownSkill, string>> = {
  // command7.c:1215
  magic_stop: '누구의 혈도를 봉쇄하실려구요?',
  // command7.c:1320
  poison_mon: '누구를 중독시키시려고요?',
  // magic3.c:169
  turn: '누구에게 주문을 거실려고요?',
  // magic3.c:297
  absorb: '누구에게 주문을 거실려고요?',
}

/** 대상 서수가 와이어 범위 밖일 때의 원문 — command7.c:1227·1333, magic3.c:185·312. */
const TARGET_NOT_FOUND = '그런 괴물은 존재하지 않습니다.'

/** 기술 동사 인자를 skill:turnCooldown 명령 또는 원문 거부 문구로 푼다. */
export function interpretTurnCooldownSkillCommand(
  skill: TurnCooldownSkill,
  parsed: ParsedCommandLine,
): CommandLineInterpretation {
  const [first] = parsed.args
  if (first === undefined) return reject(TURN_COOLDOWN_LOCAL_REJECT[skill])
  const target = toArgNameForm(first)
  if (target === null) return reject(TARGET_NOT_FOUND)
  return command({ type: 'skill:turnCooldown', skill, ...target })
}
