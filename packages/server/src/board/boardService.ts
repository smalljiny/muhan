import {
  BOARD_LINE_MAX_BYTES,
  BOARD_LIST_LIMIT,
  BOARD_NUMBER_MAX,
  BOARD_TEXT,
  BOARD_TITLE_MAX_BYTES,
  CHARACTER_NAME_MAX,
  containsForbiddenNameChars,
  stripForbiddenChatChars,
  truncateLegacyBytes,
  type BoardEntryView,
  type ServerEvent,
} from 'shared'
import type { BoardStore, StoredBoardPost } from './boardStore.js'

/**
 * 게시판 흐름 — 목록·확정·읽기·글삭제의 저장소 단계(room-bulletin-boards 스펙 §3.3, 원본 board.c).
 *
 * ## 판정 분담
 * 게시판 물건 해석·type 검사·글삭제 사용법은 동기 게이트(boardGates)가 핸들러에서 먼저 본다. 이 모듈은
 * 게이트를 통과한 게시판 키(`type`)를 받아 저장소가 필요한 판정을 원본 순서대로 한다.
 *
 * - 확정(board.c:284-310): 번호 발급 → 번호 상한 → 저장. 발급한 번호가 상한을 넘으면 저장하지 않고 까닭을
 *   답한다. 카운터는 되돌리지 않는다. 그 뒤의 번호도 모두 상한을 넘어 답이 같다. 상한 판정은 원본에
 *   없고 포트에만 있다(#361).
 * - 읽기(board.c:350-386): 없는 번호 → 삭제 글(비-DM) → 관찰자 통지 → 조회수 갱신(읽는 이 ≠ 올린이) →
 *   글. 머리의 `readnum`은 증가 **전** 값이다.
 * - 글삭제(board.c:433-452): 없는 번호 → 권한(올린이 또는 DM) → 이미 지운 글 → 원자 갱신. 관찰자 통지 없음.
 *   원본은 지운 글을 다시 지우면 되살리지만 포트는 올린이도 DM도 되살리지 못하게 한다(#361).
 * - 읽기의 갱신은 비-DM이면 삭제 글을 빼고 센다. 조회와 갱신 사이에 글이 지워지면 조회수를 바꾸지 않고
 *   "삭제된 게시물입니다."로 답한다. 비-DM의 null은 글이 사라진 경우와 가르지 않는다(다시 읽지 않는다).
 * - DM의 읽기는 조회와 원자 갱신 사이에 글이 사라졌을 때만 null을 받고 "범위에 벗어나는 게시물입니다."로
 *   답한다.
 * - 글삭제의 갱신은 지우지 않은 글만 찾는다. 조회와 갱신 사이에 글이 지워지거나 사라지면 null을 받고
 *   "삭제된 게시물입니다."로 답한다. 둘을 가르지 않는다.
 * - 올린이 비교는 이름이 아니라 캐릭터 `_id`다(D6).
 *
 * ## 송출 정규화(#338·#356)
 * 저장 스키마는 구조·길이만 본다. 와이어 이벤트를 만들 때 제목·줄은 본문 금지 문자를 지우고(앞뒤 공백
 * 보존) 40·255바이트로 자르며, 올린이 이름은 이름 금지 문자를 지운 뒤 40자로 자른다. 결과는 이벤트
 * 스키마를 늘 통과한다.
 *
 * 시각은 인자로 받는다. 저장소 오류는 잡지 않고 그대로 전파한다(로그·`internal` 응답은 핸들러 몫).
 */

/** 흐름 결과 — 성공 이벤트 또는 원문 거부 문구. */
export type BoardServiceResult =
  | { readonly ok: true; readonly event: ServerEvent }
  | { readonly ok: false; readonly message: string }

/** 명령을 친 캐릭터. `isDm`은 `boardGates.isDm(class)`로 구한다. */
export interface BoardActor {
  readonly id: string
  readonly name: string
  readonly isDm: boolean
}

/** 확정 입력 — 와이어 `board:post`의 본문(스키마 검증을 거친 값). */
export interface BoardPostDraft {
  readonly title: string
  readonly lines: readonly string[]
}

type BoardArticleEvent = Extract<ServerEvent, { type: 'board:article' }>

const OUT_OF_RANGE: BoardServiceResult = { ok: false, message: BOARD_TEXT.outOfRange }
const DELETED_POST: BoardServiceResult = { ok: false, message: BOARD_TEXT.deletedPost }
const BOARD_FULL: BoardServiceResult = { ok: false, message: BOARD_TEXT.boardFull }

/**
 * 이름 송출 정규화 — 코드 포인트마다 이름 금지 문자를 거르고 UTF-16 길이 40까지 남긴다.
 * 서로게이트 쌍은 반으로 자르지 않는다. 관찰자 행위자 이름에도 쓴다(비면 통지를 생략하는 건 호출부 몫).
 */
export function normalizeBoardName(name: string): string {
  let result = ''
  for (const char of name) {
    if (containsForbiddenNameChars(char)) continue
    if (result.length + char.length > CHARACTER_NAME_MAX) break
    result += char
  }
  return result
}

/** 제목·줄 송출 정규화 — 본문 금지 문자 제거(앞뒤 공백 보존) 뒤 바이트 폭 절단. */
function normalizeText(text: string, maxBytes: number): string {
  return truncateLegacyBytes(stripForbiddenChatChars(text), maxBytes)
}

/** 저장된 글 하나를 목록 행으로 바꾼다(board.c:156-159). */
export function toListingEntry(post: StoredBoardPost): BoardEntryView {
  return {
    number: post.number,
    author: normalizeBoardName(post.authorName),
    postedAt: post.postedAt.getTime(),
    lineCount: post.lines.length,
    readnum: post.readnum,
    title: normalizeText(post.title, BOARD_TITLE_MAX_BYTES),
  }
}

/** 저장된 글 하나를 `board:article`로 바꾼다(board.c:367-386). `readnum`은 넘긴 문서 값 그대로다. */
export function toArticle(post: StoredBoardPost): BoardArticleEvent {
  return {
    type: 'board:article',
    ...toListingEntry(post),
    lines: post.lines.map((line) => normalizeText(line, BOARD_LINE_MAX_BYTES)),
  }
}

/** 목록 — 최신 100행. 삭제 글은 DM에게만 보인다(board.c:145-146). 0행이면 빈 목록이다. */
export async function listBoard(
  store: BoardStore,
  board: number,
  actor: Pick<BoardActor, 'isDm'>,
): Promise<BoardServiceResult> {
  const posts = await store.listPosts(board, {
    includeDeleted: actor.isDm,
    limit: BOARD_LIST_LIMIT,
  })
  return { ok: true, event: { type: 'board:listing', entries: posts.map(toListingEntry) } }
}

/** 확정 — 번호 발급 → 번호 상한 → 저장(readnum 0은 저장소가 채운다) → 등록(board.c:284-310). 줄 0개도 저장한다. */
export async function postBoard(
  store: BoardStore,
  board: number,
  actor: Pick<BoardActor, 'id' | 'name'>,
  draft: BoardPostDraft,
  now: Date,
): Promise<BoardServiceResult> {
  const number = await store.allocateNumber(board)
  if (number > BOARD_NUMBER_MAX) return BOARD_FULL
  await store.insertPost({
    board,
    number,
    authorId: actor.id,
    authorName: actor.name,
    postedAt: now,
    title: draft.title,
    lines: [...draft.lines],
  })
  return { ok: true, event: { type: 'board:posted' } }
}

/** 읽기 — 범위 → 삭제 → 관찰자 통지 → 조회수 → 글(board.c:350-386). */
export async function readBoardPost(
  store: BoardStore,
  board: number,
  number: number,
  actor: Pick<BoardActor, 'id' | 'isDm'>,
  notifyRead: () => void,
): Promise<BoardServiceResult> {
  const found = await store.findPost(board, number)
  if (found === null) return OUT_OF_RANGE
  if (found.readnum < 0 && !actor.isDm) return DELETED_POST
  notifyRead()
  if (found.authorId === actor.id) return { ok: true, event: toArticle(found) }
  // 조회와 갱신 사이에 다른 캐릭터의 레인이 글을 지웠으면 비-DM은 null을 받고 조회수는 그대로다.
  // 통지는 이미 나갔다 — 경합 경로라 받아들인다.
  const before = await store.readAndCount(board, number, { includeDeleted: actor.isDm })
  if (before === null) return actor.isDm ? OUT_OF_RANGE : DELETED_POST
  return { ok: true, event: toArticle(before) }
}

/** 글삭제 — 범위 → 권한 → 이미 지운 글 → 원자 갱신(board.c:433-452). 지운 글은 되살리지 않는다(#361). */
export async function deleteBoardPost(
  store: BoardStore,
  board: number,
  number: number,
  actor: Pick<BoardActor, 'id' | 'isDm'>,
): Promise<BoardServiceResult> {
  const found = await store.findPost(board, number)
  if (found === null) return OUT_OF_RANGE
  if (found.authorId !== actor.id && !actor.isDm) {
    return { ok: false, message: BOARD_TEXT.noPermission }
  }
  if (found.readnum < 0) return DELETED_POST
  // 조회와 갱신 사이에 다른 캐릭터의 레인이 글을 지웠으면 null을 받고 저장된 값은 그대로다.
  const deleted = await store.deletePost(board, number)
  if (deleted === null) return DELETED_POST
  return { ok: true, event: { type: 'board:deleted' } }
}
