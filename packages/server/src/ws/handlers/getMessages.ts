import { withJosa } from 'shared'
import type { GetOutcome } from '../../items/get.js'

/**
 * 줍기 거부 문구 — 단일 줍기(`get.ts`)와 `모두` 줍기(`getAll.ts`)가 같이 쓴다. 두 핸들러가 서로 import하지 않게
 * 문구만 따로 둔다(get.ts → getAll.ts 한 방향 의존 유지).
 */

/** `resolveGet`의 성공 outcome. */
type SuccessOutcome = Extract<GetOutcome, { kind: 'money' | 'object' }>

/** `resolveGet`의 거부 outcome(성공 `money`·`object`를 뺀 9종). */
export type GetRejectOutcome = Exclude<GetOutcome, SuccessOutcome>

/**
 * 이름 없는 거부 문구 — spec §3.3 표의 문구를 그대로 옮긴다. `Record`가 outcome 누락을 컴파일에서 막는다
 * (train·study·attack 핸들러 선례).
 *
 * `not-yet`·`overflow`는 포트 전용 거부이고, `overflow`는 오라클 소지 상한 문구(`too-heavy`,
 * command2.c:772-775)를 재사용한다.
 */
const REJECT_MESSAGES: Record<Exclude<GetRejectOutcome['kind'], 'guarded'>, string> = {
  stone: '초인의 돌의 힘이 당신이 무언가를 줍는것을 방해합니다.',
  blind: '그런 건 보이지 않습니다.',
  'not-found': '그런건 여기 없어요.',
  'not-takeable': '주을 수 있는 물건이 아닙니다.',
  'not-yet': '아직 주울 수 없는 물건입니다.',
  overflow: '당신은 더이상 가질 수 없습니다.',
  'too-heavy': '당신은 더이상 가질 수 없습니다.',
  // command2.c:779-782 — 마침표 둘은 원본 서식의 결과다.
  'quest-done': '당신은 그것을 주울수 없습니다. 이미 당신은 임무를 완수하였습니다..',
}

/** 경비 거부 문구 — 몬스터 이름에 맞는 조사를 붙인다(오라클 `%M%j`). */
function guardedMessage(guardName: string): string {
  return `${withJosa(guardName, '이/가')} 당신이 어떤것을 줍는 것을 방해합니다.`
}

/** 거부 outcome → 사람용 문구. */
export function getRejectMessage(outcome: GetRejectOutcome): string {
  if (outcome.kind === 'guarded') return guardedMessage(outcome.guardName)
  return REJECT_MESSAGES[outcome.kind]
}
