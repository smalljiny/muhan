import { z } from 'zod'
import { containsForbiddenChatChars, containsForbiddenNameChars } from './chatText.js'
import { legacyByteWidth } from '../naming/legacyByteWidth.js'
import { correlationIdFieldSchema } from './payloads.js'

/**
 * 줄임말 명령 와이어(command-aliases 스펙 §3.2·D4). 원본 위치: 동사 `줄임말`·`줄` `global.c:367-368`,
 * 상한·저장·적재 `alias.c:10-23`, 정의·목록·삭제 `alias.c:153-228`.
 *
 * - `alias:list` — 목록. `show`는 `줄` 무인자, `sync`는 진입·재개 직후 표 동기화(D3).
 * - `alias:define` — 정의. 이름·본문 규칙만 스키마가 본다.
 * - `alias:delete` — 삭제. 이름은 1~64자만 보고 없는 이름은 서버가 원문으로 거부한다.
 *
 * 판정 분담(D6): 클라이언트가 `~!` → 이름 14바이트를 로컬 거부하고, 서버 핸들러가 중복 → "이름 본문"
 * 70바이트 → 50개 순서로 판정한다. 스키마는 클라이언트 몫(`~!`·14바이트)을 다시 막고, 70바이트 판정은
 * 표와 순서가 필요해 넣지 않는다. 문자 위생(D18)은 정의 이름에 이름 금지 문자, 본문에 본문 금지 문자를
 * 거부한다. 캐릭터 문서와 `alias:table`은 이름의 구조·길이와 본문의 길이만, 삭제 이름은 길이만 본다 — 금지
 * 집합이 넓어져도 저장된 줄임말을 로드하고 지울 수 있다(stored-name-rule-gaps 스펙 §3.2,
 * stored-alias-body-rule 스펙 §3.1).
 */

/** 캐릭터당 줄임말 최대 개수(`alias.c:15` MAX_ALIAS). */
export const ALIAS_MAX_COUNT = 50
/** 이름 최대 바이트(`alias.c:200`). */
export const ALIAS_NAME_MAX_BYTES = 14
/** 목록 행 `%-14s`의 이름 칸 폭(`alias.c:170`). */
export const ALIAS_LIST_NAME_WIDTH = ALIAS_NAME_MAX_BYTES
/** "이름 본문" 전체 최대 바이트(`alias.c:212`) — 핸들러가 판정한다. */
export const ALIAS_LINE_MAX_BYTES = 70
/** 펼친 결과 최대 바이트(`alias.c:295`). */
export const ALIAS_EXPANDED_MAX_BYTES = 255
/** `;` 분할 조각 최대 개수(`mextern.h:92` MAX_ALIAS_BUF). */
export const ALIAS_SEGMENT_MAX = 64
/** 본문 최대 글자 수 — 와이어 상한(바이트 판정은 핸들러의 70바이트가 맡는다). */
export const ALIAS_BODY_MAX = 256
/** 삭제 요청 이름 최대 글자 수. */
export const ALIAS_DELETE_NAME_MAX = 64

/** 원문 문구(`alias.c`, iconv -f euc-kr). */
export const ALIAS_TEXT = {
  // alias.c:139
  full: '더이상 줄임말을 설정할 수 없습니다.',
  // alias.c:165
  none: '설정된 줄임말이 없습니다.',
  // alias.c:168
  listHeader: '줄임말:',
  // alias.c:187
  deleted: '줄임말이 삭제되었습니다.',
  // alias.c:191
  notFound: '그 이름으로 설정된 줄임말이 없습니다.',
  // alias.c:197
  reservedName: '그 코드로는 줄임말로 설정할 수 없습니다.',
  // alias.c:201
  nameTooLong: '줄임말의 길이가 너무 깁니다.',
  // alias.c:206
  duplicate: '그 줄임말은 이미 설정되어 있습니다.',
  // alias.c:213
  lineTooLong: '줄임말의 전체적 길이가 너무 깁니다.',
  // alias.c:225
  set: '줄임말이 설정되었습니다.',
} as const

// 원본 정의 금지 코드(`alias.c:196`).
const RESERVED_ALIAS_NAME = '~!'
// 이름 안에 올 수 없는 구분 문자(공백·토크나이저 구분자 `#`).
const ALIAS_NAME_SEPARATOR = /[\s#]/u

// 저장된 줄임말 이름 — 1자 이상, 원본 바이트 폭 14 이하, 공백·`#` 없음, `~!` 아님.
const storedAliasNameSchema = z
  .string()
  .min(1)
  // 코드 포인트 수는 바이트 폭을 넘지 않으므로 폭 상한 안의 이름은 막지 않는다. abort가 없어 넘어도 refine은 돈다.
  .max(ALIAS_NAME_MAX_BYTES)
  .refine(
    (name) => legacyByteWidth(name) <= ALIAS_NAME_MAX_BYTES,
    `줄임말 이름이 ${ALIAS_NAME_MAX_BYTES}바이트를 넘는다`,
  )
  .refine((name) => !ALIAS_NAME_SEPARATOR.test(name), '줄임말 이름에 공백·#을 쓸 수 없다')
  .refine((name) => name !== RESERVED_ALIAS_NAME, '~!는 줄임말 이름으로 쓸 수 없다')

/** 정의 명령의 줄임말 이름 — 저장 이름 규칙에 이름 금지 문자 없음을 더한다. */
export const aliasNameSchema = storedAliasNameSchema.refine(
  (name) => !containsForbiddenNameChars(name),
  '줄임말 이름에 금지 문자가 있다',
)

// 저장된 줄임말 본문 — 1~256자.
const storedAliasBodySchema = z.string().min(1).max(ALIAS_BODY_MAX)

/** 정의 명령의 줄임말 본문 — 저장 본문 규칙에 본문 금지 문자 없음을 더한다(ZWNJ·ZWJ는 허용). */
export const aliasBodySchema = storedAliasBodySchema.refine(
  (body) => !containsForbiddenChatChars(body),
  '줄임말 본문에 금지 문자가 있다',
)

/** 줄임말 한 항목 — 와이어 표와 캐릭터 문서가 같은 저장 규칙을 쓴다. */
export const aliasEntrySchema = z.strictObject({
  name: storedAliasNameSchema,
  body: storedAliasBodySchema,
})
export type AliasEntry = z.infer<typeof aliasEntrySchema>

export const aliasListCommandSchema = z.strictObject({
  type: z.literal('alias:list'),
  purpose: z.enum(['show', 'sync']),
  id: correlationIdFieldSchema,
})

export const aliasDefineCommandSchema = aliasEntrySchema.extend({
  name: aliasNameSchema,
  body: aliasBodySchema,
  type: z.literal('alias:define'),
  id: correlationIdFieldSchema,
})

export const aliasDeleteCommandSchema = z.strictObject({
  type: z.literal('alias:delete'),
  name: z.string().min(1).max(ALIAS_DELETE_NAME_MAX),
  id: correlationIdFieldSchema,
})
