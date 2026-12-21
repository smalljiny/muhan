// 오라클 obj_compare(command12.c:28-80)·enemy_status(command8.c:1349-1375)·prt_time(command8.c:316-328)의
// 입력란 인자 해석(info-compare-status-time 스펙 §3.3). 비교·상태는 첫 인자(str[1])만 대상으로 보고 둘째 이후
// 인자는 버린다. 인자가 없으면 빈 target(target: '')으로 보내 서버가 "무엇을 비교하시려고요?"(c12)·"누구의 상태를
// 보시겠습니까?"(c8) 원문을 돌려주게 한다(interpretDoorCommand의 빈 출구 선례). 시간은 인자를 모두 버린다 —
// time variant는 strict라 target·ordinal을 실으면 스키마가 거부한다.
//
// 와이어가 받지 못하는 서수(0·음수·100 이상)는 보내지 않고 명령별 원문으로 로컬 거부한다(계획 P6).
// - 비교: "당신은 그런 것을 갖고 있지 않습니다."(command12.c:38)
// - 상태: "그런것은 여기에 없습니다."(command8.c:1368)
// - 봐: "그런 건 보이지 않습니다."(command2.c:270) — 봐(look, command2.c:34-273)도 첫 인자만 대상이고, 인자가
//   없으면 빈 target으로 보내 서버가 현재 방을 보여 준다(info-look-target 스펙 §3.2·계획 P6).
// 원본과의 차이(P6, 문 명령 R7과 같은 종류): 서버의 상태 판정은 대상을 찾기 전에 실명 검사(PBLIND)를 먼저 본다.
// 로컬 거부는 그 앞 단계를 건너뛰고 지목 실패 문구를 낸다.
// 누구·사용자검색(who·whois)은 인자 규칙이 달라 interpretWhoCommand로 넘긴다.
// 건강·점수(health, command4.c:30)·정보(info, command4.c:234)는 원본 함수가 인자를 읽지 않아 인자를 모두
// 버리고 고정 프레임을 보낸다. 와이어가 받지 못하는 형태가 없어 로컬 거부도 없다.
// 감정(info_obj, command3.c:958-1045)은 비교와 같은 지목 규칙이다. 인자 없음은 직업 검사가 먼저라 빈 target으로
// 보내고, 서수 범위 밖만 "당신은 그런것을 갖고 있지 않습니다."(command3.c:985)로 로컬 거부한다.

import { toArgNameForm } from './argForms.js'
import { interpretWhoCommand } from './interpretWhoCommand.js'
import type { ParsedCommandLine } from './tokenizeCommandLine.js'
import { command, reject, type CommandLineInterpretation } from './types.js'

/** 클라이언트에서 끝나는 정보 명령 거부의 원문(줄 번호는 위 머리 주석). */
export const INFO_LOCAL_REJECT = {
  compareNotCarried: '당신은 그런 것을 갖고 있지 않습니다.',
  statusNotFound: '그런것은 여기에 없습니다.',
  lookNotFound: '그런 건 보이지 않습니다.',
} as const
/** 감정 서수 범위 밖 거부 원문 — INFO_LOCAL_REJECT 표는 기존 테스트가 고정해 따로 둔다(command3.c:985). */
export const APPRAISE_NOT_CARRIED = '당신은 그런것을 갖고 있지 않습니다.'

/** 정보 동사의 오라클 함수 이름 — 동사 표(oracleVerbTable)의 handler 값. */
export type InfoHandler =
  'obj_compare' | 'info_obj' | 'enemy_status' | 'prt_time' | 'look' | 'who' | 'whois' | 'health'
  | 'info'

type TargetedAction = 'compare' | 'appraise' | 'status' | 'look'

/** 대상을 지목하는 동사의 와이어 action·서수 범위 밖 거부 문구. */
type TargetedSpec = { readonly action: TargetedAction; readonly notFound: string }

const TARGETED_SPECS: Readonly<
  Record<Exclude<InfoHandler, 'prt_time' | 'who' | 'whois' | 'health' | 'info'>, TargetedSpec>
> = {
  obj_compare: { action: 'compare', notFound: INFO_LOCAL_REJECT.compareNotCarried },
  info_obj: { action: 'appraise', notFound: APPRAISE_NOT_CARRIED },
  enemy_status: { action: 'status', notFound: INFO_LOCAL_REJECT.statusNotFound },
  look: { action: 'look', notFound: INFO_LOCAL_REJECT.lookNotFound },
}

/** 정보 동사의 인자를 info:query 명령 또는 원문 거부 문구로 푼다. 동사 값(verbValue)은 쓰지 않는다. */
export function interpretInfoCommand(
  handler: InfoHandler,
  parsed: ParsedCommandLine,
): CommandLineInterpretation {
  // 누구·사용자검색은 인자 규칙이 달라(서수 해석 없음) 전용 해석으로 넘긴다.
  if (handler === 'who' || handler === 'whois') return interpretWhoCommand(handler, parsed)
  if (handler === 'prt_time') return command({ type: 'info:query', action: 'time' })
  if (handler === 'health') return command({ type: 'info:query', action: 'health' })
  if (handler === 'info') return command({ type: 'info:query', action: 'info' })
  const spec = TARGETED_SPECS[handler]
  const [first] = parsed.args
  if (first === undefined) return command({ type: 'info:query', action: spec.action, target: '' })
  const nameForm = toArgNameForm(first)
  if (nameForm === null) return reject(spec.notFound)
  return command({ type: 'info:query', action: spec.action, ...nameForm })
}
