import { z } from 'zod'
import { containsForbiddenNameChars } from './chatText.js'
import { TARGET_HEALTH_MISMATCH, hasBarOnlyWhen, healthBarSchema } from './healthBar.js'
import { occupantRefShape } from './occupantRef.js'
import { meleeSkillSchema, selfBuffSkillSchema } from './skillCommands.js'
import { turnCooldownSkillSchema } from './skillCommands.js'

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
 * - `skill:meleeResult` — **본인에게** 1회. target은 몬스터·사람 판별 유니온이다. targetHealth는 차기가 맞았을
 *   때만 대상의 체력 막대이고 나머지는 null이다(v95). 원본에서 막대를 그리는 기술이 차기뿐이다(command8.c:1301).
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
    targetHealth: healthBarSchema.nullable(),
  })
  .refine(circleNeverKills, { message: CIRCLE_DIED_MESSAGE, path: ['died'] })
  .refine(
    (e) => hasBarOnlyWhen(e.skill === 'kick' && e.succeeded, e.targetHealth),
    TARGET_HEALTH_MISMATCH,
  )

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

/**
 * 직업 대기 공유 기술(turn-cooldown-skills 스펙 §3.2·D2·D6) — 굴림까지 간 경우에만 나간다.
 * - `skill:turnCooldownResult` — **본인에게** 1회. 대상은 몬스터뿐이다.
 * - `skill:turnCooldownObserved` — 본인을 뺀 같은 방 플레이어에게 1건씩. 원문 "그의"가 고정이라 대명사
 *   필드가 없다. 혈도봉쇄·독살포 방 문구에 수치가 있어 damage를 싣는다.
 */
const TURN_COOLDOWN_OUTCOMES = ['resisted', 'applied', 'damaged', 'destroyed', 'backlash'] as const
export const turnCooldownOutcomeSchema = z.enum(TURN_COOLDOWN_OUTCOMES)

/** 기술별 허용 갈래(§3.2 허용 표) — 혈도봉쇄·독살포 급소/피해, 방혼술 소멸, 흡성대법 언데드 반동. */
const TURN_COOLDOWN_ALLOWED: Record<z.infer<typeof turnCooldownSkillSchema>, readonly string[]> = {
  magic_stop: ['resisted', 'applied', 'damaged'],
  poison_mon: ['resisted', 'applied', 'damaged'],
  turn: ['resisted', 'damaged', 'destroyed'],
  absorb: ['resisted', 'damaged', 'backlash'],
}

const turnCooldownShape = {
  skill: turnCooldownSkillSchema,
  target: z.strictObject({ instanceId: z.string().min(1), name: z.string().min(1) }),
  outcome: turnCooldownOutcomeSchema,
  damage: meleeDamageSchema,
  died: z.boolean(),
}
type TurnCooldownFields = z.infer<z.ZodObject<typeof turnCooldownShape>>

/**
 * refine 3종 — 기술별 허용 집합, `damage > 0`은 damaged뿐(방혼술 소멸은 0, D6), died는 damaged·
 * destroyed에서만 true이고 destroyed면 항상 true다.
 */
const refineTurnCooldown = <S extends z.ZodType<TurnCooldownFields>>(schema: S) =>
  schema
    .refine((e) => TURN_COOLDOWN_ALLOWED[e.skill].includes(e.outcome), { path: ['outcome'] })
    .refine((e) => e.damage === 0 || e.outcome === 'damaged', { path: ['damage'] })
    .refine((e) => (e.outcome === 'destroyed' ? e.died : !e.died || e.outcome === 'damaged'), {
      path: ['died'],
    })

export const turnCooldownSkillResultEventSchema = refineTurnCooldown(
  z.strictObject({ type: z.literal('skill:turnCooldownResult'), ...turnCooldownShape }),
)

export const turnCooldownSkillObservedEventSchema = refineTurnCooldown(
  z.strictObject({
    type: z.literal('skill:turnCooldownObserved'),
    actor: actorSchema,
    ...turnCooldownShape,
  }),
)
