import { z } from 'zod'
import { correlationIdFieldSchema, targetOrdinalPayloadSchema } from './payloads.js'

/**
 * 직업 기술 명령 와이어(class-self-buff-skills 스펙 §3.2·G6). commands.ts가 상한에 가까워
 * accountCommands.ts 선례대로 따로 두고 clientCommandSchema에는 variant 이름만 나열해 등록한다.
 *
 * - `skill:selfBuff` — 원본 `활보법`·`신원법`·`기공집결`·`살기충전`·`참선`(command9.c haste·pray·power·
 *   accurate·meditate). skill 값은 원본 함수 이름이고 클라이언트 동사 표의 handler 값과 같다. 잠력격발은
 *   `combat:upDmg`에 남는다(비목표).
 * - `skill:melee` — 원본 `기습`·`교란`·`맹공`·`차기`(command7.c backstab, command8.c circle·bash·kick,
 *   melee-attack-skills D2). 대상 필수이고 target·ordinal은 targetOrdinalPayloadSchema를 spread한다
 *   (`progress:teach` 선례). instanceId 지목은 두지 않는다(D14). 사람·몬스터 대상 판정은 서버가 한다.
 *
 * 결과는 상관 키 없는 상태 이벤트(skillEvents.ts)이고, 거부만 error{rule_rejected}가 id를 correlationId로
 * 반향한다. `skill:` 네임스페이스는 직업 기술용이며, 후속 직업 기술 토픽(토픽 2·3)이 이 파일에 명령을 얹는다.
 *
 * 프로토콜 번호(D14): 브랜치 기준 develop + 1이다. 병합 직전 develop이 앞서 있으면 develop을 병합한 뒤
 * develop + 1로 다시 매긴다.
 */

/**
 * 자기 강화 기술 키 — shared `SELF_BUFF_SKILLS`(progression/selfBuffs.ts)와 같은 순서의 리터럴 목록이다.
 * 같은 배열임은 skillCommands.test.ts가 고정한다. skillEvents.ts가 이 스키마를 가져다 써 키 목록의 단일
 * 출처를 지킨다(optionKeySchema 선례).
 */
export const selfBuffSkillSchema = z.enum(['haste', 'pray', 'power', 'accurate', 'meditate'])

export const selfBuffCommandSchema = z.strictObject({
  type: z.literal('skill:selfBuff'),
  skill: selfBuffSkillSchema,
  id: correlationIdFieldSchema,
})

/**
 * 직업 전투 기술 키 — server `MELEE_SKILLS`(combat/meleeSkill.ts)와 같은 순서의 리터럴 목록이다. 같은
 * 배열임은 server combat/meleeSkill.wire.test.ts가 고정한다. skillEvents.ts가 이 스키마를 가져다 쓴다.
 */
export const meleeSkillSchema = z.enum(['backstab', 'circle', 'bash', 'kick'])

export const meleeSkillCommandSchema = z.strictObject({
  type: z.literal('skill:melee'),
  skill: meleeSkillSchema,
  ...targetOrdinalPayloadSchema.shape,
  id: correlationIdFieldSchema,
})

/**
 * 직업 대기 공유 기술 키(turn-cooldown-skills D2) — 원본 `혈도봉쇄`·`독살포`(command7.c magic_stop·
 * poison_mon)와 `방혼술`·`흡성대법`(magic3.c turn·absorb). 네 기술은 대기 슬롯 LT_TURNS를 공유한다.
 * server `TURN_COOLDOWN_SKILLS`(combat/turnCooldownSkill.ts)와 같은 배열임은 server
 * combat/turnCooldownSkill.wire.test.ts가 고정한다. skillEvents.ts가 이 스키마를 가져다 쓴다.
 */
export const turnCooldownSkillSchema = z.enum(['magic_stop', 'poison_mon', 'turn', 'absorb'])

/**
 * `skill:turnCooldown` — 대상은 몬스터뿐이고 필수다. target·ordinal은 targetOrdinalPayloadSchema를
 * spread하고 instanceId 지목은 두지 않는다(D12, 근접 기술 D14 선례).
 */
export const turnCooldownSkillCommandSchema = z.strictObject({
  type: z.literal('skill:turnCooldown'),
  skill: turnCooldownSkillSchema,
  ...targetOrdinalPayloadSchema.shape,
  id: correlationIdFieldSchema,
})
