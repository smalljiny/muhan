import { z } from 'zod'
import { occupantRefShape } from './occupantRef.js'

/**
 * 교환 이벤트(`item:traded`·`item:tradeObserved`, item-trade-command 스펙 §3.3). events.ts가 상한에 가까워
 * incinerateEvents.ts 선례대로 따로 둔다.
 *
 * 응답 순서(성공 시)
 * - 본인에게 `inventory:removed{ids}` → `inventory:added{item, index}`(보상이 있을 때만) → `item:traded`.
 * - 같은 방 관찰자(본인 제외)에게 `item:tradeObserved` 1건씩. 투명 행위자를 못 보는 관찰자는 건너뛴다.
 *
 * 형태
 * - `itemName`은 내놓은 아이템, `rewardName`은 받은 아이템의 표시 이름이다. null이면 몬스터가 줄 것이 없었다.
 * - 관찰자 `actor`는 item:observed 선례대로 occupantRefShape다. 보상은 관찰자에게 알리지 않는다(원본 문구).
 *
 * 상태 이벤트라 correlationId를 싣지 않는다 — 판정 거부는 error{rule_rejected, 원문}이 상관 키를 반향한다.
 */

const nameSchema = z.string().min(1)

export const itemTradedEventSchema = z.strictObject({
  type: z.literal('item:traded'),
  traderName: nameSchema,
  itemName: nameSchema,
  rewardName: nameSchema.nullable(),
})

export const itemTradeObservedEventSchema = z.strictObject({
  type: z.literal('item:tradeObserved'),
  actor: z.strictObject(occupantRefShape),
  traderName: nameSchema,
  itemName: nameSchema,
})

export type ItemTradedEvent = z.infer<typeof itemTradedEventSchema>
export type ItemTradeObservedEvent = z.infer<typeof itemTradeObservedEventSchema>
