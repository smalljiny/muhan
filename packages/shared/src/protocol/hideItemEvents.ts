import { z } from 'zod'
import { occupantRefShape } from './occupantRef.js'

/**
 * 물건 숨기기 이벤트(`world:itemHid`·`world:itemHideObserved`, hide-room-object 스펙 §3.1·§3.3). events.ts는
 * 합집합 등록을 맡고, 스키마는 searchTrackEvents.ts 선례대로 따로 둔다.
 *
 * 수신 범위
 * - 본인 결과 → `world:itemHid` — 굴림까지 간 명령의 **본인에게만** 1건.
 * - 관찰자 통지 → `world:itemHideObserved` — 성공·실패 모두 같은 방의 **본인을 뺀** 점유자에게 1건씩.
 *   행위자가 투명하고 관찰자가 그를 보지 못하면 보내지 않는다(world:hideObserved와 같은 수신자 필터). 그래서
 *   actor는 항상 occupantRef이다(null 마스킹 없음).
 *
 * `itemName`은 숨기려 한 물건의 표시 이름이다. 조사는 클라이언트가 붙인다. 바뀐 물건 목록은 뒤이은
 * world:room이 알린다. 상태 이벤트라 correlationId를 싣지 않는다.
 */

export const worldItemHidEventSchema = z.strictObject({
  type: z.literal('world:itemHid'),
  succeeded: z.boolean(),
})

export const worldItemHideObservedEventSchema = z.strictObject({
  type: z.literal('world:itemHideObserved'),
  actor: z.strictObject(occupantRefShape),
  itemName: z.string().min(1),
  succeeded: z.boolean(),
})

export type WorldItemHidEvent = z.infer<typeof worldItemHidEventSchema>
export type WorldItemHideObservedEvent = z.infer<typeof worldItemHideObservedEventSchema>
