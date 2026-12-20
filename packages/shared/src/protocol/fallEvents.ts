import { z } from 'zod'
import { occupantRefShape } from './occupantRef.js'

/**
 * 등반 낙상 본인·관찰자 이벤트(movement-gate-climb-family 스펙 §3.3 D9, v37). events.ts가 상한에 가까워
 * doorEvents.ts 선례대로 따로 둔다.
 *
 * - 본인 결과 → `world:fell` — 등반 출구(XCLIMB·XREPEL)에서 낙상 굴림에 진 **본인에게만** 1건. outcome은
 *   살아남은 경우 hurt{damage}(1 이상 정수), 사망하면 died다. 이동은 일어나지 않는다.
 * - 관찰자 통지 → `world:fellObserved` — 출발 방의 **본인을 뺀** 점유자 전원에게 1건씩. 행위자가
 *   투명(PINVIS)이고 관찰자가 그를 보지 못하면(isInvisibleTo) 그 관찰자에게는 보내지 않는다. 수신자 필터는
 *   world:hideObserved와 같다. 그래서 actor는 항상 occupantRef이다(null 마스킹 없음).
 *
 * 상태 이벤트라 correlationId를 싣지 않는다.
 */

// 본인 결과 — hurt는 피해량, died는 낙상 피해로 체력이 바닥난 경우다.
export const fellEventSchema = z.strictObject({
  type: z.literal('world:fell'),
  outcome: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('hurt'), damage: z.number().int().min(1) }),
    z.strictObject({ kind: z.literal('died') }),
  ]),
})

// 관찰자 통지 — died는 행위자가 낙상으로 죽었는지다.
export const fellObservedEventSchema = z.strictObject({
  type: z.literal('world:fellObserved'),
  actor: z.strictObject(occupantRefShape),
  died: z.boolean(),
})
