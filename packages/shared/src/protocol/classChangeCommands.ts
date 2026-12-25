import { z } from 'zod'
import { correlationIdFieldSchema } from './payloads.js'

/**
 * 직업전환 명령(`progress:classChangeOpen`·`progress:classChange`, class-change-command 스펙 §3.2).
 * commands.ts가 상한에 가까워 따로 두고 clientCommandSchema에는 union 등록만 더한다(forgeCommands.ts 선례).
 * 원본은 command7.c change_class(:1111-1148)·chg_class_main(:1149-1174)·change_class_ok(:1175-1196)다.
 *
 * 대화·확정 규칙
 * - 둘 다 인자가 없다(progress:train 선례). 새 직업은 서버가 확정 시점의 지금 방에서 정한다(D8) — 직업을
 *   와이어로 받으면 조작 프레임으로 다른 직업을 고를 수 있다.
 * - 원본 PREADI 확인 줄은 클라이언트 composer `classChange` 갈래가 받는다. 서버는 대화 상태를 갖지 않고,
 *   확정 명령도 진입 판정을 지금 방·지금 문서로 다시 탄다(D7).
 * - 거부는 `error{rule_rejected, 원문}` 1건이고 상태를 바꾸지 않는다. 결과는 상관 키 없는 상태 이벤트다.
 * - 직업·경험치·레벨만 바꾸고 저장 스키마는 그대로다(D2).
 *
 * id는 상관 키(선택) — 거부 error만 이 id를 correlationId로 반향한다.
 */

/**
 * 원문 문구 표(스펙 §3.1·§3.7). 원본의 빨간색(ANSI)과 앞뒤 줄바꿈은 버리고, 확인 질문 끝의 입력 표시(`: `)는
 * composer 자리표시가 맡으므로 버린다. 띄어쓰기·마침표는 원문 그대로다(D18 — 취소 문구는 마침표가 없다).
 */
export const CLASS_CHANGE_TEXT = {
  // command7.c:1119-1124
  blind: '당신은 눈이 멀어 직업전환을 할 수 없습니다!',
  // command7.c:1125-1128
  notTrainingRoom: '이 곳은 수련장이 아닙니다!',
  // command7.c:1134-1137
  classLocked: '당신은 직업전환을 할 수 없는 직업을 갖고 있습니다.',
  // command7.c:1138-1141 — 원문 띄어쓰기("수련하는곳에서는") 그대로
  sameClass: '직업전환을 하려면 자신이 수련하는곳에서는 할 수 없습니다.',
  // command7.c:1142-1145 — 확인 질문의 첫 줄로도 쓴다(:1181-1187)
  insufficientExp: '직업전환을 하려면 경험치 10만이 필요합니다.',
  // command7.c:1181-1187
  confirmQuestion: '정말로 직업전환을 하시겠습니까?(예/아니오)',
  // command7.c:1193-1194
  cancelled: '직업전환이 되지 않았습니다',
  // command7.c:1168
  changed: '당신의 직업이 전환되었습니다.',
} as const

/** 열기 — 진입 판정(C1~C6)을 통과하면 서버가 progress:classChangeComposing으로 확인을 허락한다. */
export const classChangeOpenCommandSchema = z.strictObject({
  type: z.literal('progress:classChangeOpen'),
  id: correlationIdFieldSchema,
})

/** 확정 — 확인 줄이 `예`로 시작하면 composer가 보낸다. 게이트를 다시 본 뒤 적용한다. */
export const classChangeCommandSchema = z.strictObject({
  type: z.literal('progress:classChange'),
  id: correlationIdFieldSchema,
})

export type ClassChangeOpenCommand = z.infer<typeof classChangeOpenCommandSchema>
export type ClassChangeCommand = z.infer<typeof classChangeCommandSchema>
