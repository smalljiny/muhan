import { z } from 'zod'
import { occupantRefShape } from './occupantRef.js'

/**
 * 태워·소각 이벤트(`item:incinerated`·`item:incinerateObserved`, item-burn-appraise 스펙 §3.2). events.ts가
 * 상한에 가까워 giveEvents.ts 선례대로 따로 둔다. 착용 소각 `item:burned`(equipEvents.ts)와는 다른 이벤트다.
 *
 * 응답 순서(성공 시)
 * - 본인에게 `inventory:removed{ids}` → `item:incinerated` → `character:stats`(보상 경험치·금화 반영).
 * - 같은 방 관찰자(본인 제외)에게 `item:incinerateObserved` 1건씩.
 *
 * 형태
 * - `itemName`은 태운 물건의 표시 이름이다. 조사는 클라이언트가 붙인다.
 * - `jackpot`은 행운 보상(스펙 §1.1.1 10행)이 걸렸는지다 — 문구 갈래를 정한다.
 * - 관찰자 `actor`는 item:observed 선례대로 occupantRefShape다.
 *
 * 상태 이벤트라 correlationId를 싣지 않는다 — 판정 거부는 error{rule_rejected, 원문}이 상관 키를 반향한다.
 */

const itemNameSchema = z.string().min(1)

export const itemIncineratedEventSchema = z.strictObject({
  type: z.literal('item:incinerated'),
  itemName: itemNameSchema,
  jackpot: z.boolean(),
})

export const itemIncinerateObservedEventSchema = z.strictObject({
  type: z.literal('item:incinerateObserved'),
  actor: z.strictObject(occupantRefShape),
  itemName: itemNameSchema,
  jackpot: z.boolean(),
})

export type ItemIncineratedEvent = z.infer<typeof itemIncineratedEventSchema>
export type ItemIncinerateObservedEvent = z.infer<typeof itemIncinerateObservedEventSchema>
