import { z } from 'zod'
import { containsForbiddenNameChars } from './chatText.js'
import { CHARACTER_NAME_MAX } from './payloads.js'
import {
  BOARD_LIST_LIMIT,
  BOARD_MAX_LINES,
  BOARD_NUMBER_MAX,
  boardLinesSchema,
  boardTitleViewSchema,
} from './boardCommands.js'

/**
 * 게시판 이벤트(room-bulletin-boards 스펙 §3.2·D7·D10·OQ4). 모두 상태 이벤트라 correlationId를
 * 받지 않는다(strict). 문구·서식은 클라이언트가 `BOARD_TEXT`로 그린다.
 *
 * - `board:listing` — 목록(0~100행, 최신순). 0행이면 "등록된 게시물이 없습니다."
 * - `board:composing` — 쓰기 허락. composer 게시판 갈래(제목 단계)를 시작시킨다.
 * - `board:posted`·`board:deleted` — 등록·삭제/복구.
 * - `board:article` — 글 하나(머리 세 줄 + 본문). `readnum`은 증가 전 값이다.
 * - `board:observed` — 방 관찰자 통지(목록·쓰기 시작·읽기, `board.c:106·219·365`).
 *
 * 송출 단계가 이름·제목의 금지 문자를 지우고 자르므로 `author`는 0~40자, `title`은 0~40바이트를
 * 허용한다(명령 `board:post.title`은 1~40바이트).
 */

/** 표시용 이름 — 이름 금지 문자 없음, 최대 40자. */
const boardNameSchema = z
  .string()
  .max(CHARACTER_NAME_MAX, { abort: true })
  .refine((name) => !containsForbiddenNameChars(name), '이름에 금지 문자가 있다')

/** 목록 한 행 — 번호·올린이·올린 시각(epoch ms, OQ4)·줄 수·조회(음수 = 삭제됨)·제목. */
export const boardEntryViewSchema = z.strictObject({
  number: z.int().min(1).max(BOARD_NUMBER_MAX),
  author: boardNameSchema,
  postedAt: z.int().min(0),
  lineCount: z.int().min(0).max(BOARD_MAX_LINES),
  readnum: z.int(),
  title: boardTitleViewSchema,
})
export type BoardEntryView = z.infer<typeof boardEntryViewSchema>

/** 관찰자 통지 행동 — 목록·쓰기 시작·읽기(글삭제는 통지 없음, D7). */
export const boardObservedActionSchema = z.enum(['list', 'write', 'read'])

export const boardListingEventSchema = z.strictObject({
  type: z.literal('board:listing'),
  entries: z.array(boardEntryViewSchema).max(BOARD_LIST_LIMIT),
})

export const boardComposingEventSchema = z.strictObject({ type: z.literal('board:composing') })

export const boardPostedEventSchema = z.strictObject({ type: z.literal('board:posted') })

export const boardArticleEventSchema = z.strictObject({
  type: z.literal('board:article'),
  ...boardEntryViewSchema.shape,
  lines: boardLinesSchema,
})

export const boardDeletedEventSchema = z.strictObject({
  type: z.literal('board:deleted'),
  restored: z.boolean(),
})

export const boardObservedEventSchema = z.strictObject({
  type: z.literal('board:observed'),
  actor: boardNameSchema.min(1),
  action: boardObservedActionSchema,
})
