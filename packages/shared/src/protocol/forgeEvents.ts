import { z } from 'zod'
import { occupantRefShape } from './occupantRef.js'
import { forgeVariantSchema } from './forgeCommands.js'

/**
 * 대장간 이벤트(`forge:composing`·`forge:made`·`forge:observed`, smithy-forge-commands 스펙 §3.2). events.ts가
 * 상한에 가까워 incinerateEvents.ts 선례대로 따로 둔다.
 *
 * 응답 순서 — `forge:open`
 * - 진입 게이트(대장간 방 → 무기만들기는 방 611)를 통과하면 본인에게 `forge:composing` 1건.
 *
 * 응답 순서 — `forge:make`(스펙 §3.3)
 * 0. 라이브 범위 해석(없으면 error{internal}).
 * 1. 대장간 방이 아니면 거부. 2. 무기만들기이고 방 611이 아니면 거부.
 * 3. 제련 금강석이고 직업이 막혔으면 거부. 4. 템플릿 900 + kind - 1이 없으면 error{internal}.
 * 5. 금화가 합계보다 적으면 거부. 6. 템플릿을 복사해 재료·담금질·이름을 덮어쓴다.
 * 7. 새 문서 먼저, 금화 차감 꼬리로 영속한다.
 * 8. 같은 방 관찰자(본인 제외, 투명 행위자를 못 보면 건너뜀)에게 `forge:observed` 1건씩.
 * 9. 본인에게 `inventory:added` → `character:stats` → `forge:made`.
 * 거부는 원문 error{rule_rejected} 1건이고 상태를 바꾸지 않는다.
 *
 * 상태 이벤트라 correlationId를 싣지 않는다 — 판정 거부는 error가 상관 키를 반향한다.
 */

/** 본인 — composer forge 갈래를 연다. */
export const forgeComposingEventSchema = z.strictObject({
  type: z.literal('forge:composing'),
  variant: forgeVariantSchema,
  // 제련이고 직업이 불제자·무사·도술사면 true(금강석 거부), 무기만들기는 늘 false.
  classBarred: z.boolean(),
})

/** 본인 — "주인이 당신에게 새로 제작된 무기를 건네줍니다." */
export const forgeMadeEventSchema = z.strictObject({ type: z.literal('forge:made') })

/** 같은 방 관찰자(본인 제외). actor는 item:incinerateObserved 선례대로 occupantRefShape다. */
export const forgeObservedEventSchema = z.strictObject({
  type: z.literal('forge:observed'),
  actor: z.strictObject(occupantRefShape),
})

export type ForgeComposingEvent = z.infer<typeof forgeComposingEventSchema>
export type ForgeMadeEvent = z.infer<typeof forgeMadeEventSchema>
export type ForgeObservedEvent = z.infer<typeof forgeObservedEventSchema>
