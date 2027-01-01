import { BOARD_TEXT, BOARD_TYPES, type ItemInstance, type RoomNode } from 'shared'
import { DM } from '../combat/constants.js'
import { resolveRoomItem } from '../world/roomTargetResolvers.js'

/**
 * 게시판 명령의 동기 게이트 — 원본 `look_board`(board.c:77-83)·`list_board`(:105-117)·
 * `writeboard`(:187-193)·`write_board`(:218-230)·`read_board`(:334-342)·`del_board`(:402-425)·
 * `readscroll`(magic1.c:364-372)의 앞 판정을 옮긴다(room-bulletin-boards 스펙 §1.1.1·§3.3, D4·D6).
 *
 * - 물건 찾기: 방 바닥에서 키워드 `"게시판"` 첫 일치(`find_obj(…, "게시판", 1)`, 시야 게이트 포함).
 *   목록·쓰기·읽기는 `special`을 보지 않고, 글삭제만 `special == SP_BOARD`를 요구한다(방 3339 비대칭).
 * - type 검사: 물건 `type`이 `board_dir` 표(`BOARD_TYPES`) 안이어야 한다. 게시판 키는 `type`이다.
 *
 * 목록·쓰기 시작은 "물건 찾기 → 관찰자 통지 → type 검사" 순서라(:105·:109, :218·:222) 두 단계를
 * 따로 노출한다. 통지가 없는 경로는 `resolveBoard`로 한 번에 본다.
 *
 * 순수 함수다 — 입력을 읽기만 하고 저장소·시각·rng를 쓰지 않는다.
 */

/** 게시판 물건 special — `mtype.h:556 #define SP_BOARD 4`. */
export const SP_BOARD = 4 // mtype.h:556

/** 목록 경로가 읽는 물건 필드 — 방 바닥 물건과 `봐`가 찾은 소지품 모두 된다. */
export type BoardObject = Pick<ItemInstance, 'type'>

/** 게이트 거부 — 원문 문구. */
export interface BoardGateRejection {
  readonly ok: false
  readonly message: string
}

/** 게이트 결과. */
export type BoardGateResult = { readonly ok: true } | BoardGateRejection

/** 물건 찾기 옵션. */
export interface FindBoardOptions {
  /** 글삭제처럼 `special == SP_BOARD`를 요구하면 true(board.c:411). */
  readonly requireSpecial: boolean
  /** 물건이 없을 때 문구. 기본은 "이곳에는 게시판이 없습니다.", 읽기는 "무엇을 읽습니까?"(magic1.c:369). */
  readonly notFoundMessage?: string
}

const PASS: BoardGateResult = { ok: true }

/** 원본 `class < DM` 판정의 반대 — DM(12)만 true, SUB_DM(11)·CARETAKER(10)는 false. */
export function isDm(characterClass: number): boolean {
  return characterClass >= DM
}

/** 1단계 — 방 바닥 키워드 `"게시판"` 첫 일치 물건(board.c:77-83·408-414). */
export function findBoardItem(
  room: RoomNode,
  observerFlags: string,
  options: FindBoardOptions,
): { readonly ok: true; readonly item: ItemInstance } | BoardGateRejection {
  const item = resolveRoomItem(room, '게시판', observerFlags, 1)
  const notFound = options.notFoundMessage ?? BOARD_TEXT.noBoard
  if (item === undefined) return { ok: false, message: notFound }
  if (options.requireSpecial && item.special !== SP_BOARD) return { ok: false, message: notFound }
  return { ok: true, item }
}

/** 2단계 — 물건 `type`이 게시판 표 안인지(board.c:109-117). 통과하면 게시판 키를 돌려준다. */
export function checkBoardType(
  item: BoardObject,
): { readonly ok: true; readonly board: number } | BoardGateRejection {
  if (!BOARD_TYPES.has(item.type)) return { ok: false, message: BOARD_TEXT.invalidBoard }
  return { ok: true, board: item.type }
}

/**
 * 두 단계를 한 번에 — 관찰자 통지가 사이에 없는 경로(확정·읽기·글삭제)와 방 뷰의 시설(`world/roomView.ts`).
 * 방 뷰는 관찰자 flags로 PDINVI만 넘긴다. 여기서 다른 flag를 보게 하면 방 뷰도 함께 고친다.
 */
export function resolveBoard(
  room: RoomNode,
  observerFlags: string,
  options: FindBoardOptions,
): { readonly ok: true; readonly item: ItemInstance; readonly board: number } | BoardGateRejection {
  const found = findBoardItem(room, observerFlags, options)
  if (!found.ok) return found
  const typed = checkBoardType(found.item)
  if (!typed.ok) return typed
  return { ok: true, item: found.item, board: typed.board }
}

/** 글삭제 사용법 — 비-DM의 1번 글삭제는 사용법으로 거부한다(board.c:402-406). */
export function checkDeleteUsage(number: number, actorIsDm: boolean): BoardGateResult {
  if (number === 1 && !actorIsDm) return { ok: false, message: BOARD_TEXT.deleteUsage }
  return PASS
}
