import { z } from 'zod'
import { debuffEffectKindSchema } from './magicEvents.js'
import { occupantRefShape } from './occupantRef.js'

/**
 * 공격 주문·디버프 PvP 통지(pvp-spell-debuff-opening 스펙 §3.5 D14, v44). events.ts가 상한에 가까워
 * pvpEvents.ts 선례대로 따로 둔다.
 *
 * - 공격 주문 피해자 → `magic:pvpReceived` — 사람 대상 공격 주문을 맞은 피해자 1명에게 1건. 피해자가 시전자를
 *   보지 못하면(투명 시전자) actor를 null로 보낸다(magic:received 선례).
 * - 공격 주문 관찰자 → `magic:pvpObserved` — 시전자와 피해자를 **뺀** 같은 방 점유자에게 1건씩. 둘 중 하나라도
 *   보지 못하는 관찰자에게는 보내지 않으므로 actor·target은 항상 occupantRef다. 원본 방 문구에 피해량이 없어
 *   damage를 싣지 않는다(magic1.c:1138-1139·:1259-1260).
 * - 디버프 피해자 → `magic:debuffReceived` — 사람 대상 디버프를 받은 피해자 1명에게 1건. 관찰자는 기존
 *   magic:debuffObserved를 받는다. resisted:true는 이혼대법 반탄(magic8.c:748-756)뿐이라 charm만 허용하고,
 *   expLoss는 백치술 적용(magic7.c:516의 손실량)일 때만 필수·그 밖에는 금지한다.
 *
 * 시전자 본인 결과는 기존 magic:cast가 담는다(D14). 셋 다 상태 이벤트라 correlationId를 싣지 않는다 —
 * 거부는 기존처럼 error{rule_rejected}가 상관 키를 반향한다.
 */

// 공격 주문 피해자 — 보이지 않는 시전자는 null이다.
export const magicPvpReceivedEventSchema = z.strictObject({
  type: z.literal('magic:pvpReceived'),
  actor: z.strictObject(occupantRefShape).nullable(),
  spellName: z.string().min(1),
  damage: z.int().min(0),
  died: z.boolean(),
})

// 공격 주문 관찰자 — 시전자·피해자 모두 occupantRef다.
export const magicPvpObservedEventSchema = z.strictObject({
  type: z.literal('magic:pvpObserved'),
  actor: z.strictObject(occupantRefShape),
  target: z.strictObject(occupantRefShape),
  spellName: z.string().min(1),
  died: z.boolean(),
})

// 디버프 피해자 — 반탄은 charm만, 경험 손실량은 백치술 적용일 때만 싣는다.
export const magicDebuffReceivedEventSchema = z
  .strictObject({
    type: z.literal('magic:debuffReceived'),
    actor: z.strictObject(occupantRefShape).nullable(),
    spellName: z.string().min(1),
    effect: debuffEffectKindSchema,
    resisted: z.boolean(),
    expLoss: z.int().min(0).optional(),
  })
  .refine((e) => !e.resisted || e.effect === 'charm', {
    path: ['resisted'],
    message: 'resisted:true는 effect가 charm일 때만 허용한다',
  })
  .refine((e) => (e.expLoss !== undefined) === (e.effect === 'drainExp' && !e.resisted), {
    path: ['expLoss'],
    message: 'expLoss는 effect가 drainExp이고 resisted:false일 때만 필수이고 그 밖에는 금지한다',
  })
