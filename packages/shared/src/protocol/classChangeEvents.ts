import { z } from 'zod'

/**
 * 직업전환 이벤트(`progress:classChangeComposing`·`progress:classChanged`, class-change-command 스펙 §3.2).
 * events.ts가 상한에 가까워 forgeEvents.ts 선례대로 따로 둔다.
 *
 * 응답 순서
 * - `progress:classChangeOpen`: 진입 판정을 통과하면 본인에게 `progress:classChangeComposing` 1건.
 * - `progress:classChange`: 게이트를 다시 통과해 적용하면 본인에게 `progress:classChanged` → `character:stats`.
 *   바뀐 레벨·경험치·최대치는 character:stats가 싣고, 직업 값은 싣지 않는다 — 클라이언트에 직업 라이브
 *   상태가 없다.
 * - 거부는 원문 error{rule_rejected} 1건이고 상태를 바꾸지 않는다. 관찰자 통지는 없다.
 *
 * 상태 이벤트라 correlationId를 싣지 않는다 — 판정 거부는 error가 상관 키를 반향한다.
 */

/** 본인 — composer classChange 갈래를 연다. */
export const classChangeComposingEventSchema = z.strictObject({
  type: z.literal('progress:classChangeComposing'),
})

/** 본인 — "당신의 직업이 전환되었습니다." */
export const classChangedEventSchema = z.strictObject({ type: z.literal('progress:classChanged') })

export type ClassChangeComposingEvent = z.infer<typeof classChangeComposingEventSchema>
export type ClassChangedEvent = z.infer<typeof classChangedEventSchema>
