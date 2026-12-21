import { z } from 'zod'
import { occupantRefShape } from './occupantRef.js'

/**
 * 검색·추적 이벤트(`world:searched`·`world:searchObserved`·`world:tracked`·`world:trackObserved`,
 * search-track-skills 스펙 §3.2). events.ts가 상한에 가까워 fallEvents.ts 선례대로 따로 둔다.
 *
 * 수신 범위
 * - 본인 결과 → `world:searched`·`world:tracked` — 굴림까지 간 명령의 **본인에게만** 1건(핸들러 반환).
 * - 관찰자 통지 → `world:searchObserved`(성공·실패 모두)·`world:trackObserved`(성공 때만) — 같은 방의
 *   **본인을 뺀** 점유자 전원에게 1건씩. 행위자가 투명(PINVIS)이고 관찰자가 그를 보지 못하면
 *   (isInvisibleTo) 그 관찰자에게는 보내지 않는다(world:hideObserved와 같은 수신자 필터). 그래서 actor는
 *   항상 occupantRef이다(null 마스킹 없음).
 *
 * 형태
 * - `finds[]`는 원본 출력 순서(출구 → 물건 → 사람 → 몬스터)다. `name`은 서버가 정한 표시 이름(출구·물건·
 *   몬스터는 name, 사람은 캐릭터 이름)이고 조사·`님`은 클라이언트가 붙인다. 찾은 사람의 characterId는 싣지
 *   않는다.
 * - `actorMale`은 관찰 문구의 `그`/`그녀` 선택값이다(character.gender === 1이면 true).
 * - `world:tracked`는 outcome이 found일 때만 direction(방의 마지막 퇴장 출구 이름)이 문자열이다(refine).
 *
 * 상태 이벤트라 correlationId를 싣지 않는다 — 굴림 전 거부는 error{rule_rejected, 원문}이 상관 키를 반향한다.
 */

const FOUND_DIRECTION_MESSAGE = 'outcome이 found일 때만 direction이 있어야 한다'

const searchFindSchema = z.strictObject({
  kind: z.enum(['exit', 'item', 'player', 'creature']),
  name: z.string().min(1),
})

// 본인 검색 결과 — 찾은 것이 없으면 빈 배열이다.
export const worldSearchedEventSchema = z.strictObject({
  type: z.literal('world:searched'),
  finds: z.array(searchFindSchema),
})

// 검색 관찰자 통지 — found는 본인이 하나라도 찾았는지다.
export const worldSearchObservedEventSchema = z.strictObject({
  type: z.literal('world:searchObserved'),
  actor: z.strictObject(occupantRefShape),
  found: z.boolean(),
  actorMale: z.boolean(),
})

// 본인 추적 결과 — failed는 굴림 실패, none은 방에 흔적이 없음, found는 흔적 방향을 찾음이다.
// Zod 4의 refine은 ZodObject를 그대로 돌려줘 discriminatedUnion 멤버로 둘 수 있다(item:given 선례).
export const worldTrackedEventSchema = z
  .strictObject({
    type: z.literal('world:tracked'),
    outcome: z.enum(['failed', 'none', 'found']),
    direction: z.string().min(1).nullable(),
  })
  .refine((event) => (event.outcome === 'found') === (event.direction !== null), {
    path: ['direction'],
    message: FOUND_DIRECTION_MESSAGE,
  })

// 추적 관찰자 통지 — 성공했을 때만 보낸다.
export const worldTrackObservedEventSchema = z.strictObject({
  type: z.literal('world:trackObserved'),
  actor: z.strictObject(occupantRefShape),
})

export type WorldSearchedEvent = z.infer<typeof worldSearchedEventSchema>
export type WorldSearchObservedEvent = z.infer<typeof worldSearchObservedEventSchema>
export type WorldTrackedEvent = z.infer<typeof worldTrackedEventSchema>
export type WorldTrackObservedEvent = z.infer<typeof worldTrackObservedEventSchema>
