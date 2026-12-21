// 직업 전투 기술(기습·교란·맹공·차기 — command7.c backstab, command8.c circle·bash·kick)의 입력란 해석
// (melee-attack-skills D12). 토크나이저가 마지막 단어를 동사로 보므로 실제 입력은 `<대상>[ 서수] <동사>`다.
// 첫 인자(str[1]·val[1])만 대상으로 쓰고 둘째 이후 인자는 버린다. 클래스·실명·무기·대기·대상 해석·PvP
// 판정은 전부 서버가 맡는다. handler 값(원본 함수 이름)이 그대로 와이어 skill 값이다.
//
// 로컬 거부는 둘뿐이다.
// - 인자 없음(원본 `cmnd->num < 2`) — 기술별 원문. 알려진 차이(D12): 기습은 원본이 클래스(command7.c:352)를
//   인자보다 먼저 보므로, 도둑·자객이 아닌 사용자가 인자 없이 치면 원본은 클래스 문구를 낸다.
// - 대상 서수가 와이어 범위 밖 — 원본 find_crt는 서수 0·음수·초과에서 대상을 찾지 못해 기술별 "그런 …없습니다"
//   문구를 낸다. 와이어가 받지 못하는 서수는 보내지 않는다(interpretTeachCommand 선례).

import type { ClientCommand } from 'shared/protocol'

import { toArgNameForm } from './argForms.js'
import type { ParsedCommandLine } from './tokenizeCommandLine.js'
import { command, reject, type CommandLineInterpretation } from './types.js'

/** 직업 전투 기술 키 — 동사 표(oracleVerbTable)의 handler 값이자 와이어 skill 값. */
export type MeleeSkill = Extract<ClientCommand, { type: 'skill:melee' }>['skill']

/** 클라이언트에서 끝나는 기술별 거부의 원문(끝의 `\n`만 뺀다). */
export const MELEE_LOCAL_REJECT: Readonly<
  Record<MeleeSkill, { readonly missingTarget: string; readonly targetNotFound: string }>
> = {
  // command7.c:358·379
  backstab: { missingTarget: '누구를 기습하시려구요?', targetNotFound: '그런건 여기 없어요.' },
  // command8.c:353·376
  circle: { missingTarget: '누구를 교란시키려구요?', targetNotFound: '그런것은 여기 없습니다.' },
  // command8.c:500·523
  bash: { missingTarget: '누굴 때립니까?', targetNotFound: '그런 것은 여기 없습니다.' },
  // command8.c:1170·1193
  kick: { missingTarget: '누굴 공격합니까?', targetNotFound: '그런 것은 여기 없습니다.' },
}

/** 기술 동사 인자를 skill:melee 명령 또는 원문 거부 문구로 푼다. */
export function interpretMeleeSkillCommand(
  skill: MeleeSkill,
  parsed: ParsedCommandLine,
): CommandLineInterpretation {
  const texts = MELEE_LOCAL_REJECT[skill]
  const [first] = parsed.args
  if (first === undefined) return reject(texts.missingTarget)
  const target = toArgNameForm(first)
  if (target === null) return reject(texts.targetNotFound)
  return command({ type: 'skill:melee', skill, ...target })
}
