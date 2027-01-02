import { z } from 'zod'
import {
  ALIGNMENT_CHOICES,
  CREATION_STAT_MAX,
  CREATION_STAT_MIN,
  CREATION_STAT_TOTAL,
  GENDER_CHOICES,
  LAST_CREATE_CLASS,
  LAST_CREATE_RACE,
  WEAPON_CHOICES,
} from './characterCreation.js'
import { commandIdSchema, correlationIdFieldSchema } from './payloads.js'

/**
 * 캐릭터를 고르는 상태에서만 받는 만들기·삭제 명령(character-create-screen 스펙 §3.1). commands.ts가 상한에 가까워
 * 따로 둔다.
 */

/** 이름과 확인하는 글의 거친 상한. 이름의 규칙은 checkCharacterName이 까닭과 함께 판정한다. */
const TEXT_MAX = 256

const statSchema = z.int().min(CREATION_STAT_MIN).max(CREATION_STAT_MAX)

export const createCharacterCommandSchema = z.strictObject({
  type: z.literal('session:createCharacter'),
  name: z.string().min(1).max(TEXT_MAX),
  gender: z.literal(GENDER_CHOICES.map((choice) => choice.code)),
  class: z.int().min(1).max(LAST_CREATE_CLASS),
  race: z.int().min(1).max(LAST_CREATE_RACE),
  // [힘, 민첩, 맷집, 지식, 신앙심]. 종족 보정을 더하기 전 값이다.
  stats: z
    .tuple([statSchema, statSchema, statSchema, statSchema, statSchema])
    .refine((stats) => stats.reduce((sum, stat) => sum + stat, 0) <= CREATION_STAT_TOTAL),
  weapon: z.literal(WEAPON_CHOICES.map((choice) => choice.code)),
  alignment: z.literal(ALIGNMENT_CHOICES.map((choice) => choice.code)),
  id: correlationIdFieldSchema,
})

export const deleteCharacterCommandSchema = z.strictObject({
  type: z.literal('session:deleteCharacter'),
  characterId: commandIdSchema,
  // 정확한 글인지는 서버가 본다. 다르면 형식 오류가 아니라 규칙에 따른 거부다.
  confirm: z.string().min(1).max(TEXT_MAX),
  id: correlationIdFieldSchema,
})
