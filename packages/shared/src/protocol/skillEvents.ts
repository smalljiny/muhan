import { z } from 'zod'
import { containsForbiddenNameChars } from './chatText.js'
import { occupantRefShape } from './occupantRef.js'
import { meleeSkillSchema, selfBuffSkillSchema } from './skillCommands.js'

/**
 * 직업 기술 이벤트(class-self-buff-skills 스펙 §3.2·G6). events.ts가 상한에 가까워 accountEvents.ts
 * 선례대로 따로 둔다. 모두 상태 이벤트라 correlationId를 싣지 않는다. 자격·사용 중·무기·대기 거부는 이
 * 이벤트가 아니라 error{rule_rejected}다.
 *
 * - `skill:selfBuffResult` — 굴림까지 간 경우 **본인에게만** 1회. succeeded는 굴림 성공 여부다. 성공이면
 *   뒤이어 character:stats가 유효 능력치를 알린다(combat:upDmgResult 선례).
 * - `skill:selfBuffObserved` — 같은 방의 **본인을 뺀** 플레이어에게 1건씩. actor는 occupantRefShape이고
 *   이름은 생성 이름과 같은 금지 문자 규칙(containsForbiddenNameChars)을 더 건다. 문장 전용이다.
 * - `skill:selfBuffExpired` — 만료 정리 루틴이 효과를 정리할 때 **본인에게만** 기술 1개마다 1건.
 *
 * 직업 전투 기술(melee-attack-skills 스펙 §3.2) — 굴림까지 간 경우에만 나간다.
 * - `skill:meleeResult` — **본인에게** 1회. target은 몬스터·사람 판별 유니온이다.
 * - `skill:meleeReceived` — 사람 **피해자에게** 1회. 피해자가 보지 못하는 공격자면 attacker가 null이다.
 * - `skill:meleeObserved` — 공격자(사람 대상이면 피해자도)를 뺀 같은 방 플레이어에게 1건씩. 원본 방 문구에
 *   수치가 없어 damage를 싣지 않는다.
 * succeeded는 기습·맹공·차기는 명중, 교란은 성공률 통과다. damage는 실패·교란이면 0이고, 교란은 died가 항상
 * false다(refine). attackerMale·actorMale은 기습 빗맞음 문구의 "그가/그녀가"에만 쓴다.
 */

const actorSchema = z.strictObject({
  ...occupantRefShape,
  name: occupantRefShape.name.refine((n) => !containsForbiddenNameChars(n), {
    message: '이름에 금지 문자가 있다',
  }),
})

export const selfBuffResultEventSchema = z.strictObject({
  type: z.literal('skill:selfBuffResult'),
  skill: selfBuffSkillSchema,
  succeeded: z.boolean(),
})

export const selfBuffObservedEventSchema = z.strictObject({
  type: z.literal('skill:selfBuffObserved'),
  skill: selfBuffSkillSchema,
  actor: actorSchema,
  succeeded: z.boolean(),
})

export const selfBuffExpiredEventSchema = z.strictObject({
  type: z.literal('skill:selfBuffExpired'),
  skill: selfBuffSkillSchema,
})

/** 직업 전투 기술 대상 — 몬스터(instanceId)·사람(characterId) 판별 유니온. */
const meleeTargetSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('creature'),
    instanceId: z.string().min(1),
    name: z.string().min(1),
  }),
  z.strictObject({ kind: z.literal('player'), ...actorSchema.shape }),
])

const meleeOutcomeShape = { succeeded: z.boolean(), died: z.boolean() }
const meleeDamageSchema = z.int().nonnegative()

/** 교란(circle)은 피해·처치가 없어 died가 항상 false다. */
const circleNeverKills = (e: { skill: string; died: boolean }): boolean =>
  !(e.skill === 'circle' && e.died)
const CIRCLE_DIED_MESSAGE = '교란은 died가 false다'

export const meleeSkillResultEventSchema = z
  .strictObject({
    type: z.literal('skill:meleeResult'),
    skill: meleeSkillSchema,
    target: meleeTargetSchema,
    ...meleeOutcomeShape,
    damage: meleeDamageSchema,
  })
  .refine(circleNeverKills, { message: CIRCLE_DIED_MESSAGE, path: ['died'] })

export const meleeSkillReceivedEventSchema = z
  .strictObject({
    type: z.literal('skill:meleeReceived'),
    skill: meleeSkillSchema,
    attacker: actorSchema.nullable(),
    attackerMale: z.boolean(),
    ...meleeOutcomeShape,
    damage: meleeDamageSchema,
  })
  .refine(circleNeverKills, { message: CIRCLE_DIED_MESSAGE, path: ['died'] })

export const meleeSkillObservedEventSchema = z
  .strictObject({
    type: z.literal('skill:meleeObserved'),
    skill: meleeSkillSchema,
    actor: actorSchema,
    actorMale: z.boolean(),
    target: meleeTargetSchema,
    ...meleeOutcomeShape,
  })
  .refine(circleNeverKills, { message: CIRCLE_DIED_MESSAGE, path: ['died'] })
