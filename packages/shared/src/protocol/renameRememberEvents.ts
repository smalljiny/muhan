import { z } from 'zod'
import { occupantRefShape } from './occupantRef.js'

/**
 * 명명·기억 이벤트(`item:renamed`·`item:renameObserved`·`item:remembered`·`item:rememberObserved`,
 * item-rename-stone-memory 스펙 §3.2). events.ts가 상한에 가까워 forgeEvents.ts 선례대로 따로 둔다.
 *
 * 응답 순서(스펙 §3.3·§3.4)
 * 1. 대상이 없거나 명명 불가·광장·이미 기억한 돌이면 원문 error{rule_rejected} 1건, 상태 불변.
 * 2. 명명의 빈 이름은 대상·명명 가능 판정 뒤 응답 없이 끝난다(D6).
 * 3. 물건을 제자리 교체하고 저장 표시를 1회 남긴다.
 * 4. 같은 방 관찰자(본인 제외, 투명 행위자를 못 보면 건너뜀)에게 관찰 이벤트 1건씩 — 본인 반환 전.
 * 5. 본인에게 `inventory:updated` → `item:renamed` | `item:remembered`.
 *
 * 상태 이벤트라 correlationId를 싣지 않는다 — 판정 거부는 error가 상관 키를 반향한다.
 */

/** 본인 — "이름 명명 되었습니다." */
export const itemRenamedEventSchema = z.strictObject({ type: z.literal('item:renamed') })

/** 같은 방 관찰자(본인 제외) — "<이름>님이 자신의 물건에 이름을 명명합니다." */
export const itemRenameObservedEventSchema = z.strictObject({
  type: z.literal('item:renameObserved'),
  actor: z.strictObject(occupantRefShape),
})

/** 본인 — 초인의 돌에 장소를 기억시킨 두 줄. */
export const itemRememberedEventSchema = z.strictObject({ type: z.literal('item:remembered') })

/** 같은 방 관찰자(본인 제외) — 기억 관찰 두 줄. */
export const itemRememberObservedEventSchema = z.strictObject({
  type: z.literal('item:rememberObserved'),
  actor: z.strictObject(occupantRefShape),
})

export type ItemRenamedEvent = z.infer<typeof itemRenamedEventSchema>
export type ItemRenameObservedEvent = z.infer<typeof itemRenameObservedEventSchema>
export type ItemRememberedEvent = z.infer<typeof itemRememberedEventSchema>
export type ItemRememberObservedEvent = z.infer<typeof itemRememberObservedEventSchema>
