import { z } from 'zod'
import { TARGET_HEALTH_MISMATCH, hasBarOnlyWhen, healthBarSchema } from './healthBar.js'
import { occupantRefShape } from './occupantRef.js'
import { wireAttackSchema } from './wireAttack.js'

/**
 * PvP 공격·피격·관찰 이벤트(pvp-gate-opening 스펙 §3.6 D12, v41). events.ts가 상한에 가까워
 * fallEvents.ts 선례대로 따로 둔다.
 *
 * - 공격자 본인 → `combat:pvpAttacked` — 사람 대상 공격이 게이트를 통과하면 공격자에게 1건(핸들러 반환).
 *   top-level fumble과 대상의 체력 막대 targetHealth(빗나가면 null, v95)는 공격자 본인 정보라 이 이벤트에만 싣는다.
 * - 피해자 → `combat:pvpReceived` — 맞은 플레이어에게 1건. 피해자가 공격자를 보지 못하면(투명 공격자,
 *   isInvisibleTo) attacker를 null로 보낸다. null 허용은 이 이벤트뿐이다.
 * - 관찰자 → `combat:pvpObserved` — 공격자와 피해자를 **뺀** 같은 방 점유자에게 1건씩. 공격자나 피해자를
 *   보지 못하는(투명, PDINVI 없음) 관찰자에게는 보내지 않는다(broadcastToObservers의 행위자·subjectIds
 *   필터, 스펙 D13). 그래서 attacker·target은 항상 occupantRef이다(null 마스킹 없음).
 *
 * 판정 필드(hit·damage·critical·died·attacks)는 세 이벤트가 한 shape을 공유하고, attacks 원소는
 * combat:attacked·combat:observed와 같은 wireAttackSchema다. damage에 하한을 두지 않는 것도
 * combat:attacked 선례다. 셋 다 상태 이벤트라 correlationId를 싣지 않는다 — 거부는 기존처럼
 * error{rule_rejected}가 상관 키를 반향한다.
 */

// 세 이벤트가 공유하는 판정 필드.
const pvpJudgementShape = {
  hit: z.boolean(),
  damage: z.int(),
  critical: z.boolean(),
  died: z.boolean(),
  attacks: z.array(wireAttackSchema),
}

// 공격자 본인 결과 — 대상 플레이어와 판정, 본인 fumble, 대상의 체력 막대.
export const pvpAttackedEventSchema = z
  .strictObject({
    type: z.literal('combat:pvpAttacked'),
    target: z.strictObject(occupantRefShape),
    ...pvpJudgementShape,
    fumble: z.boolean(),
    targetHealth: healthBarSchema.nullable(),
  })
  .refine((e) => hasBarOnlyWhen(e.hit, e.targetHealth), TARGET_HEALTH_MISMATCH)

// 피해자 통지 — 보이지 않는 공격자는 null이다.
export const pvpReceivedEventSchema = z.strictObject({
  type: z.literal('combat:pvpReceived'),
  attacker: z.strictObject(occupantRefShape).nullable(),
  ...pvpJudgementShape,
})

// 관찰자 통지 — 공격자·피해자 모두 occupantRef다.
export const pvpObservedEventSchema = z.strictObject({
  type: z.literal('combat:pvpObserved'),
  attacker: z.strictObject(occupantRefShape),
  target: z.strictObject(occupantRefShape),
  ...pvpJudgementShape,
})
