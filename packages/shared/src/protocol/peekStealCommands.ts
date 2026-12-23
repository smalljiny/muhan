import { z } from 'zod'
import { correlationIdFieldSchema, targetOrdinalPayloadSchema } from './payloads.js'

/**
 * 엿봐·훔쳐 명령(`world:peek`·`world:steal`, 기준 문서 와이어 요약). commands.ts가 상한에 가까워
 * 따로 두고 clientCommandSchema에는 union 등록만 더한다(searchTrackCommands.ts 선례). 원본은 command4.c
 * peek(:940-1028)·command6.c steal(:723-884)이다.
 *
 * 지목 규칙
 * - 엿봐(`target`·`ordinal`) — 같은 방 몬스터·사람 이름 접두와 서수. 형태·상한은 기존 지목 필드
 *   (targetOrdinalPayloadSchema: 1..COMMAND_TARGET_MAX자, 서수 1..99·생략 = 1)를 그대로 쓴다.
 * - 훔쳐 물건(`target`·`ordinal`) — 대상의 미착용 소지품 이름·서수. 대상(`victim`·`victimOrdinal`)은
 *   같은 출처의 이름·서수다(줘의 recipient 선례). 몬스터 → 사람 탐색 순서는 서버가 정한다.
 *
 * 응답 경계 — id는 상관 키(선택)다. 굴림 전 거부(직업·대기·보호·게이트 등)는 error{rule_rejected, 원문}이
 * 이 id를 correlationId로 반향하고, 굴림까지 간 결과는 상관 키 없는 상태 이벤트(world:peeked·world:stole)다.
 */

// 훔쳐 대상 이름·서수 — 물건 지목과 같은 출처(targetOrdinalPayloadSchema)다.
const victimShape = {
  victim: targetOrdinalPayloadSchema.shape.target,
  victimOrdinal: targetOrdinalPayloadSchema.shape.ordinal,
}

export const worldPeekCommandSchema = z.strictObject({
  type: z.literal('world:peek'),
  ...targetOrdinalPayloadSchema.shape,
  id: correlationIdFieldSchema,
})

export const worldStealCommandSchema = z.strictObject({
  type: z.literal('world:steal'),
  ...targetOrdinalPayloadSchema.shape,
  ...victimShape,
  id: correlationIdFieldSchema,
})

export type WorldPeekCommand = z.infer<typeof worldPeekCommandSchema>
export type WorldStealCommand = z.infer<typeof worldStealCommandSchema>
