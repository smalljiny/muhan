import { z } from 'zod'
import { containsForbiddenChatChars } from './chatText.js'
import { legacyByteWidth } from '../naming/legacyByteWidth.js'
import { correlationIdFieldSchema } from './payloads.js'

/**
 * 게시판 명령 와이어(room-bulletin-boards 스펙 §3.2·D3·D4·D5·D10). 원본 위치: 동사 `읽어`·`써`·`글삭제`·
 * `게시판` `global.c:310·381-383`, 목록·쓰기·읽기·글삭제 `board.c:66-456`, 읽기 진입 `magic1.c:364-375`.
 *
 * - `board:list` — 목록(`look_board`). 인자가 없다.
 * - `board:compose` — 쓰기 시작(`writeboard`). 서버가 게시판을 판정한 뒤 composer를 연다.
 * - `board:post` — 쓰기 확정. 제목과 모은 줄 전체를 한 번에 싣는다(시작과 같은 게이트를 다시 탄다, D5).
 * - `board:read` — `<번호> 읽어`(번호 ≥ 2, #1은 원본에서도 읽기 경로가 없다).
 * - `board:delete` — `게시판 <번호> 글삭제`(같은 명령이 복구도 한다).
 *
 * 판정 분담: 스키마는 형식(제목·줄 바이트 폭, 줄 수, 금지 문자, 번호 범위)만 본다. 게시판 해석·
 * type 표·권한·번호 존재는 서버가, 금지 문자 제거와 40·255바이트 절단은 클라이언트가 맡는다(D10).
 */

/** 제목 최대 원본 바이트 폭(`BOARD_INDEX.title[40]`, `board.c:262` strncpy 40). */
export const BOARD_TITLE_MAX_BYTES = 40
/** 줄 최대 원본 바이트 폭 — 원본은 상한이 없다(D10). */
export const BOARD_LINE_MAX_BYTES = 255
/** 글 하나의 최대 줄 수 — 원본은 상한이 없다(D10). */
export const BOARD_MAX_LINES = 100
/** 목록 한 번에 보내는 최신 글 수(D10). 원본은 20행씩 쪽을 넘긴다. */
export const BOARD_LIST_LIMIT = 100
/** 글 번호 상한 — 와이어 범위 검사용(번호 발급은 서버 원자 카운터, D3). */
export const BOARD_NUMBER_MAX = 999999

/** 게시판 물건 `type` 집합(`board.c:33-57` `board_dir`) — 100 info, 101~115 family1~15, 116 family, 120 user. */
export const BOARD_TYPES: ReadonlySet<number> = new Set([
  100, 101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 112, 113, 114, 115, 116, 120,
])

/** 원문 문구(`board.c`·`magic1.c`, iconv -f euc-kr). 앞뒤 줄바꿈은 버린다. */
export const BOARD_TEXT = {
  // board.c:81 (board.c:191·412 같은 문구)
  noBoard: '이곳에는 게시판이 없습니다.',
  // board.c:115 (board.c:228·340·423 같은 문구)
  invalidBoard: '잘못된 게시판입니다.',
  // board.c:126
  noPosts: '등록된 게시물이 없습니다.',
  // board.c:141 — 구분선(`-` 75개, :142-143)과 행 서식(:156-159)은 클라이언트가 그린다
  listHeader: ' 번호 올린이       날짜  줄수 조회 제목',
  // board.c:249
  titlePrompt: '제목: ',
  // board.c:258 (board.c:281 같은 문구)
  cancelled: '게시물 작성을 취소합니다.',
  // board.c:266
  composeGuide: '게시물을 작성합니다. 끝내시려면 행의 처음에 [.]을 입력하십시요.',
  // board.c:267
  composeCancelGuide: '중간에 취소하시려면 행의 처음에 [!!]를 입력하십시요.',
  // board.c:309
  posted: '게시물이 등록되었습니다.',
  // magic1.c:369
  readWhat: '무엇을 읽습니까?',
  // board.c:352 (board.c:434 같은 문구)
  outOfRange: '범위에 벗어나는 게시물입니다.',
  // board.c:360
  deletedPost: '삭제된 게시물입니다.',
  // board.c:404
  deleteUsage: '사용법: 게시판 <번호> 글삭제',
  // board.c:441
  noPermission: '당신에게는 삭제할 권한이 없습니다.',
  // board.c:448
  deleted: '게시물이 삭제되었습니다.',
  // board.c:451
  restored: '삭제된 게시물을 복구하였습니다.',
  // 포트 문구 — 글 줄 수 상한(D10)
  tooLong: '게시물이 너무 깁니다. 줄 처음에 [.]을 치면 등록합니다.',
  // 포트 문구 — 캐릭터별 직렬 레인 가득 참
  busy: '게시판 일을 보고 있습니다. 잠시 후 다시 하세요.',
} as const

/** 원본 바이트 폭 상한과 본문 금지 문자만 보는 문자열(빈 문자열·앞뒤 공백 허용). */
function byteBoundedText(maxBytes: number, label: string) {
  return (
    z
      .string()
      // 코드 포인트 수는 바이트 폭을 넘지 않으므로 큰 입력을 refine 전에 싸게 거른다.
      .max(maxBytes, { abort: true })
      .refine((text) => legacyByteWidth(text) <= maxBytes, `${label}이 ${maxBytes}바이트를 넘는다`)
      .refine((text) => !containsForbiddenChatChars(text), `${label}에 금지 문자가 있다`)
  )
}

/** 표시용 제목 — 0~40바이트. 송출 정규화로 비어도 통과한다(이벤트 쪽). */
export const boardTitleViewSchema = byteBoundedText(BOARD_TITLE_MAX_BYTES, '게시물 제목')

/** 명령 제목 — 1~40바이트, 본문 금지 문자 없음(앞뒤 공백 허용). 빈 제목은 클라이언트가 로컬 취소한다. */
export const boardTitleSchema = z.string().min(1).pipe(boardTitleViewSchema)

/** 글 한 줄 — 빈 줄 허용, 원본 바이트 폭 255 이하, 본문 금지 문자 없음(앞뒤 공백 허용). */
export const boardLineSchema = byteBoundedText(BOARD_LINE_MAX_BYTES, '게시물 줄')

/** 글 본문 — 0~100줄. */
export const boardLinesSchema = z.array(boardLineSchema).max(BOARD_MAX_LINES)

/** 글 번호 — 정수, 상한 999999. 하한은 명령마다 다르다(읽기 2, 글삭제 1). */
const boardNumber = (min: number) => z.int().min(min).max(BOARD_NUMBER_MAX)

export const boardListCommandSchema = z.strictObject({
  type: z.literal('board:list'),
  id: correlationIdFieldSchema,
})

export const boardComposeCommandSchema = z.strictObject({
  type: z.literal('board:compose'),
  id: correlationIdFieldSchema,
})

export const boardPostCommandSchema = z.strictObject({
  type: z.literal('board:post'),
  title: boardTitleSchema,
  lines: boardLinesSchema,
  id: correlationIdFieldSchema,
})

export const boardReadCommandSchema = z.strictObject({
  type: z.literal('board:read'),
  number: boardNumber(2),
  id: correlationIdFieldSchema,
})

export const boardDeleteCommandSchema = z.strictObject({
  type: z.literal('board:delete'),
  number: boardNumber(1),
  id: correlationIdFieldSchema,
})
