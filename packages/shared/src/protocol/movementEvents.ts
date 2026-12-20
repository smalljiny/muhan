import { z } from 'zod'
import { occupantRefShape } from './occupantRef.js'

/**
 * 이동 확장(귀환·경계) 본인·관찰자 이벤트(movement-command-extensions 스펙 §3.3 D10, v45). events.ts가 상한에
 * 가까워 doorEvents.ts 선례대로 따로 둔다. 눌러는 도달 가능한 결과가 거부뿐이라 성공 이벤트가 없다(D1).
 *
 * - `world:recalled` — 귀환한 **본인에게만** 1건. mpDrained는 레벨 21 이상 비무적이라 도력을 빼앗겼는지다.
 * - `world:recallObserved` — 출발 방(phase vanished)과 도착 방(phase appeared)의 **본인을 뺀** 점유자에게
 *   1건씩. 행위자가 PDMINV면 보내지 않고, 투명 행위자는 감지하지 못하는 관찰자에게 보내지 않는다(D5).
 * - `world:prepared` — 경계를 시작한 **본인에게만** 1건. 원본 문구에 인자가 없어 필드가 없다.
 * - `world:prepareObserved` — 같은 방의 **본인을 뺀** 점유자에게 1건씩(투명 행위자 생략, D5).
 *
 * 관찰자 이벤트의 actor는 항상 occupantRef이다(null 마스킹 없음). 상태 이벤트라 correlationId를 싣지 않는다 —
 * 거부만 error{rule_rejected, 원문}가 상관 키를 반향한다.
 */

export const recalledEventSchema = z.strictObject({
  type: z.literal('world:recalled'),
  mpDrained: z.boolean(),
})

export const recallObservedEventSchema = z.strictObject({
  type: z.literal('world:recallObserved'),
  actor: z.strictObject(occupantRefShape),
  phase: z.enum(['vanished', 'appeared']),
})

export const preparedEventSchema = z.strictObject({
  type: z.literal('world:prepared'),
})

export const prepareObservedEventSchema = z.strictObject({
  type: z.literal('world:prepareObserved'),
  actor: z.strictObject(occupantRefShape),
})
