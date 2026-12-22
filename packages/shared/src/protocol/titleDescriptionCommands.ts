import { z } from 'zod'
import { legacyByteWidth } from '../naming/legacyByteWidth.js'
import { containsForbiddenNameChars } from './chatText.js'
import { commandIdSchema } from './payloads.js'

/**
 * 칭호·칭호삭제·묘사 명령(title-description-commands 스펙 §3.2·§3.3)의 상한·원문 문구·스키마.
 * 원본은 alias.c set_title(:322-351)·clear_title(:353-370), command12.c description(:463-498)이다.
 *
 * - 와이어와 입력란은 이름 금지 문자를 막는다. 저장 스키마는 길이만 본다 — 금지 집합을 넓혀도 기존 문서
 *   로드가 깨지지 않는다(D3·D4).
 * - 서버가 붙이는 끝 공백 하나는 묘사 몸통에 넣지 않는다(D6). 사용자가 더 친 끝 공백은 원문이라 그대로 둔다.
 * - 거부는 `error{rule_rejected, 원문}`이고, 결과는 상관 키 없는 본인 상태 이벤트다.
 */

/** 칭호 최대 바이트(`alias.c:335`). */
export const TITLE_MAX_BYTES = 78
/** 묘사 입력 줄 전체의 최대 바이트(`command12.c:487`) — 입력란이 판정한다. */
export const DESCRIPTION_LINE_MAX_BYTES = 31
/** 묘사 몸통 최대 바이트 — 줄 상한에서 가장 짧은 동사 `묘`(2)와 공백(1)을 뺀 값이다. */
export const DESCRIPTION_MAX_BYTES = 28
/** 묘사 저장값 최대 바이트 — 원본 필드 `description[80]`에서 끝 NUL을 뺀 값이다. */
export const DESCRIPTION_STORE_MAX_BYTES = 79

/** 원문 문구(iconv -f euc-kr). 띄어쓰기·마침표는 원문 그대로다(D7). 칭호 인자는 그려진 칭호다. */
export const TITLE_DESCRIPTION_TEXT = {
  // alias.c:335-337
  titleTooLong: '칭호가 너무 깁니다.',
  // alias.c:359-363
  titleNotSet: '칭호가 설정되어 있지 않습니다.',
  // command12.c:487-490
  descriptionTooLong: '묘사가 너무 깁니다.',
  // command12.c:480-485
  descriptionCleared: '당신은 서 있습니다.',
  // alias.c:331
  titleCurrent: (title: string, name: string) => `당신은 ${title} ${name}입니다.`,
  // alias.c:344 — 칭호삭제 확인(alias.c:368)도 같은 틀이다
  titleChanged: (title: string, name: string) => `당신은 이제부터 ${title} ${name}입니다.`,
  // command12.c:496 — 저장값의 끝 공백이 띄어쓰기가 된다
  descriptionSet: (description: string) => `당신은 이제부터 ${description}서 있습니다.`,
} as const

/** 원본 바이트 폭이 max 이하인 문자열. UTF-16 길이는 폭을 넘지 않으므로 큰 입력을 먼저 싸게 거른다. */
const legacyBytesSchema = (max: number) =>
  z
    .string()
    .max(max, { abort: true })
    .refine((text) => legacyByteWidth(text) <= max, `${max}바이트를 넘는다`)

/** 와이어 문자열 — 폭 상한에 더해 이름 금지 문자가 없고 공백 아닌 글자가 하나 이상이다. */
const visibleTextSchema = (max: number) =>
  legacyBytesSchema(max)
    .refine((text) => !containsForbiddenNameChars(text), '금지 문자가 있다')
    .refine((text) => text.trim() !== '', '보이는 글자가 없다')

/** 칭호 원문(색 코드·앞뒤 공백 포함) — 명령·이벤트·정보 결과가 함께 쓴다. */
export const playerTitleTextSchema = visibleTextSchema(TITLE_MAX_BYTES)
/** 묘사 몸통 — `''`는 지우기다(D2). */
const descriptionBodySchema = z.union([z.literal(''), visibleTextSchema(DESCRIPTION_MAX_BYTES)])

/** 캐릭터 문서의 칭호 — 길이만 본다. `''`는 칭호 없음이다. */
export const storedTitleSchema = legacyBytesSchema(TITLE_MAX_BYTES)
/** 캐릭터 문서의 묘사(끝 공백 포함) — 길이만 본다. */
export const storedDescriptionSchema = legacyBytesSchema(DESCRIPTION_STORE_MAX_BYTES)

/** 지금 칭호 보기. */
export const showTitleCommandSchema = z.strictObject({
  type: z.literal('character:showTitle'),
  id: commandIdSchema.optional(),
})

/** 칭호 설정. */
export const setTitleCommandSchema = z.strictObject({
  type: z.literal('character:setTitle'),
  title: playerTitleTextSchema,
  id: commandIdSchema.optional(),
})

/** 칭호 삭제. */
export const clearTitleCommandSchema = z.strictObject({
  type: z.literal('character:clearTitle'),
  id: commandIdSchema.optional(),
})

/** 묘사 설정·지우기. */
export const setDescriptionCommandSchema = z.strictObject({
  type: z.literal('character:setDescription'),
  description: descriptionBodySchema,
  id: commandIdSchema.optional(),
})
