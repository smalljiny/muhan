import { z } from 'zod'
import { socialActionSchema } from '../protocol/socialActions.js'

/**
 * 몬스터 키워드 대화 자원(`data/talk/talk.json`)의 경계 스키마(monster-keyword-talk D4).
 *
 * 자원은 `packages/port/convertTalk.js`가 만든다. 변환기는 CommonJS라 이 스키마를 쓰지 않고,
 * 서버 로더가 읽을 때 검증한다. `objectId`의 템플릿 존재는 여기서 보지 않는다 — 원본도 실행 때 `load_obj`로 안다.
 */

/** 키워드 최대 글자 수. 원본 입력 절단(20바이트)보다 짧은 키만 자원에 있다. */
export const TALK_KEY_MAX = 20
/** 응답 최대 글자 수. 원본 `fgets(…, 1024)` 버퍼 크기다. */
export const TALK_RESPONSE_MAX = 1024

export const SPELL_NAME_MAX = 20
const FILE_NAME_MAX = 80
const ENTRIES_PER_FILE_MAX = 64

/** 응답 뒤 몬스터 행동 — 원본 `talk_action`(command8.c:883-1010)의 네 갈래. */
export const talkActionSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('attack') }).strict(),
  z
    .object({
      kind: z.literal('social'),
      verb: socialActionSchema,
      /** 원본 행동 대상 단어가 `PLAYER`면 참 — 대화한 플레이어를 대상으로 행동한다. */
      targetPlayer: z.boolean(),
    })
    .strict(),
  z.object({ kind: z.literal('cast'), spell: z.string().min(1).max(SPELL_NAME_MAX) }).strict(),
  z.object({ kind: z.literal('give'), objectId: z.number().int().positive() }).strict(),
])

/** 대화 한 항목. `action`이 null이면 응답만 한다. */
export const talkEntrySchema = z
  .object({
    key: z.string().min(1).max(TALK_KEY_MAX),
    response: z.string().max(TALK_RESPONSE_MAX),
    action: talkActionSchema.nullable(),
  })
  .strict()

/** 자원 전체. `files`의 키는 원본 파일 이름(`<이름의 공백→_>-<레벨>`)이고 항목은 파일 안 순서다. */
export const talkCorpusSchema = z
  .object({
    generatedFrom: z.string(),
    encoding: z.string(),
    files: z.record(
      z.string().min(1).max(FILE_NAME_MAX),
      z.array(talkEntrySchema).max(ENTRIES_PER_FILE_MAX),
    ),
  })
  .strict()

export type TalkAction = z.infer<typeof talkActionSchema>
export type TalkEntry = z.infer<typeof talkEntrySchema>
export type TalkCorpus = z.infer<typeof talkCorpusSchema>
