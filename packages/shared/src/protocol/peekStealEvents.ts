import { z } from 'zod'
import { occupantRefShape } from './occupantRef.js'

/**
 * 엿봐·훔쳐 이벤트(`world:peeked`·`world:peekNoticed`·`world:peekObserved`·`world:stole`·
 * `world:stealNoticed`·`world:stealObserved`, peek-steal-skills 스펙 §3.5). events.ts가 상한에 가까워
 * searchTrackEvents.ts 선례대로 따로 둔다.
 *
 * 수신 범위(본인·대상·관찰자 × 두 동사)
 * - 본인 결과 → `world:peeked`·`world:stole` — 굴림까지 간 명령의 **본인에게만** 1건(핸들러 반환).
 * - 대상 통지 → `world:peekNoticed`(엿봐 들킴)·`world:stealNoticed`(훔쳐 실패) — **사람 대상에게만** 1건.
 *   행위자 이름은 행위자가 투명해도 늘 싣는다(원본 `%s` 원문 이름).
 * - 관찰자 통지 → `world:peekObserved`(엿봐 들킴)·`world:stealObserved`(훔쳐 실패) — 같은 방의 행위자·대상을
 *   뺀 점유자에게 1건씩. 투명한 행위자를 보지 못하는 관찰자(PDINVI 없음)에게는 보내지 않고, 사람 대상이
 *   투명하면 그 대상을 보지 못하는 관찰자에게도 보내지 않는다(world:hideObserved 선례).
 *   그래서 actor는 늘 occupantRef이다.
 * - 훔쳐 성공은 대상·관찰자에게 알리지 않는다(원본). 사람 대상의 소지품 동기화는 기존 `inventory:removed`,
 *   행위자 쪽은 `inventory:added`가 맡고, 은신·투명 해제는 기존 `world:unveiled{cause:'skill'}`를 쓴다.
 *
 * 형태
 * - `targetName`·`victimName`·`itemName`은 서버가 정한 표시 이름(사람은 캐릭터 이름, 몬스터·물건은 name)이고
 *   `님`·조사는 클라이언트가 붙인다.
 * - `world:peeked`의 `targetMale`은 소지품 문구의 `그`/`그녀` 선택값이다. 실패하면 대상 문구가 없으므로
 *   null이고 items도 비어 있다(refine). `items`는 미착용 소지품 이름을 입력 순서대로 싣는다(같은 이름 묶음 없음).
 *
 * 상태 이벤트라 correlationId를 싣지 않는다 — 굴림 전 거부는 error{rule_rejected, 원문}이 상관 키를 반향한다.
 */

const PEEKED_MALE_MESSAGE = 'outcome이 failed일 때만 targetMale이 null이어야 한다'
const PEEKED_ITEMS_MESSAGE = 'outcome이 failed이면 items가 비어 있어야 한다'

// 대상 종류 — 사람과 몬스터만 엿보거나 훔칠 수 있다.
const victimKindSchema = z.enum(['player', 'creature'])
const actorSchema = z.strictObject(occupantRefShape)

// 본인 엿봐 결과 — seen이면 대상 대명사와 미착용 소지품 이름 목록(빈 배열 허용)이다.
// Zod 4의 refine은 ZodObject를 그대로 돌려줘 discriminatedUnion 멤버로 둘 수 있다(world:tracked 선례).
export const worldPeekedEventSchema = z
  .strictObject({
    type: z.literal('world:peeked'),
    outcome: z.enum(['failed', 'seen']),
    targetMale: z.boolean().nullable(),
    items: z.array(z.string().min(1)),
  })
  .refine((event) => (event.outcome === 'failed') === (event.targetMale === null), {
    path: ['targetMale'],
    message: PEEKED_MALE_MESSAGE,
  })
  .refine((event) => event.outcome !== 'failed' || event.items.length === 0, {
    path: ['items'],
    message: PEEKED_ITEMS_MESSAGE,
  })

// 엿봐 들킴 — 사람 대상에게.
export const worldPeekNoticedEventSchema = z.strictObject({
  type: z.literal('world:peekNoticed'),
  actor: actorSchema,
})

// 엿봐 들킴 — 관찰자에게.
export const worldPeekObservedEventSchema = z.strictObject({
  type: z.literal('world:peekObserved'),
  actor: actorSchema,
  targetName: z.string().min(1),
  targetKind: victimKindSchema,
})

// 본인 훔쳐 결과 — 몬스터 실패 문구(그가 당신을 공격합니다)는 victimKind로 고른다.
export const worldStoleEventSchema = z.strictObject({
  type: z.literal('world:stole'),
  outcome: z.enum(['stolen', 'failed']),
  victimKind: victimKindSchema,
  itemName: z.string().min(1),
})

// 훔쳐 실패 — 사람 대상에게.
export const worldStealNoticedEventSchema = z.strictObject({
  type: z.literal('world:stealNoticed'),
  actor: actorSchema,
  itemName: z.string().min(1),
})

// 훔쳐 실패 — 관찰자에게.
export const worldStealObservedEventSchema = z.strictObject({
  type: z.literal('world:stealObserved'),
  actor: actorSchema,
  victimName: z.string().min(1),
  victimKind: victimKindSchema,
})

export type WorldPeekedEvent = z.infer<typeof worldPeekedEventSchema>
export type WorldPeekNoticedEvent = z.infer<typeof worldPeekNoticedEventSchema>
export type WorldPeekObservedEvent = z.infer<typeof worldPeekObservedEventSchema>
export type WorldStoleEvent = z.infer<typeof worldStoleEventSchema>
export type WorldStealNoticedEvent = z.infer<typeof worldStealNoticedEventSchema>
export type WorldStealObservedEvent = z.infer<typeof worldStealObservedEventSchema>
