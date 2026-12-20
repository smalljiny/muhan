import { z } from 'zod'
import { containsForbiddenNameChars } from './chatText.js'
import { occupantRefShape } from './occupantRef.js'
import { selfBuffSkillSchema } from './skillCommands.js'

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
