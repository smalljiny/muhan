import { z } from 'zod'
import { correlationIdFieldSchema, targetOrdinalPayloadSchema } from './payloads.js'

/**
 * 줘 명령(`item:give`·`item:giveGold`, item-give-command 스펙 §3.2, v57). commands.ts가 상한에 가까워
 * 따로 두고 clientCommandSchema에는 union 등록만 더한다(bankCommands.ts 선례). 원본은 command8.c
 * give(:28-134)·give_money(:143-193)다.
 *
 * 지목 규칙
 * - 물건(`target`·`ordinal`) — 미착용 소지품 이름 접두와 서수. 형태·상한은 기존 지목 필드
 *   (targetOrdinalPayloadSchema: 1..COMMAND_TARGET_MAX자, 서수 1..99·생략 = 1)를 그대로 쓴다.
 * - 받는 쪽(`recipient`·`recipientOrdinal`) — 같은 출처의 이름·서수. 물건은 같은 방 사람만, 금화는 같은 방
 *   사람을 먼저 찾고 없으면 몬스터를 찾는다 — 탐색 순서는 서버가 정한다(스키마는 이름만 싣는다).
 * - 금액(`amount`) — item:dropGold와 같은 1..MAX_SAFE_INTEGER 정수.
 *
 * id는 상관 키(선택) — 결과는 상관 키 없는 상태 이벤트(item:given 등)이고 거부만 error가 이 id를
 * correlationId로 반향한다.
 */

// 받는 쪽 이름·서수 — 물건 지목과 같은 출처(targetOrdinalPayloadSchema)다.
const recipientShape = {
  recipient: targetOrdinalPayloadSchema.shape.target,
  recipientOrdinal: targetOrdinalPayloadSchema.shape.ordinal,
}

export const itemGiveCommandSchema = z.strictObject({
  type: z.literal('item:give'),
  ...targetOrdinalPayloadSchema.shape,
  ...recipientShape,
  id: correlationIdFieldSchema,
})

export const itemGiveGoldCommandSchema = z.strictObject({
  type: z.literal('item:giveGold'),
  amount: z.int().min(1).max(Number.MAX_SAFE_INTEGER),
  ...recipientShape,
  id: correlationIdFieldSchema,
})

export type ItemGiveCommand = z.infer<typeof itemGiveCommandSchema>
export type ItemGiveGoldCommand = z.infer<typeof itemGiveGoldCommandSchema>
