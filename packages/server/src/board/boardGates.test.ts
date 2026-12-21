import { describe, it, expect } from 'vitest'
import type { ItemInstance } from 'shared'
import { OINVIS, PDINVI } from '../world/hexFlags.js'
import { flagsHex, makeItem, makeRoom, NO_FLAGS } from '../world/roomFixtures.testutil.js'
import {
  SP_BOARD,
  checkBoardType,
  checkDeleteUsage,
  findBoardItem,
  isDm,
  resolveBoard,
} from './boardGates.js'

/**
 * 게시판 해석 게이트 — 원본 `look_board`(board.c:77-83)·`list_board`(:105-117)·`writeboard`(:187-193)·
 * `write_board`(:218-230)·`read_board`(:334-342)·`del_board`(:402-425)와 `readscroll`(magic1.c:364-372).
 * 원문 대조: `iconv -f euc-kr -t utf-8 -c legacy/muhan/src/board.c | sed -n '1,460p'`.
 * 기대 문구는 리터럴로 적는다(구현 상수를 import하지 않는다).
 */

const NO_BOARD = '이곳에는 게시판이 없습니다.'
const INVALID_BOARD = '잘못된 게시판입니다.'
const DELETE_USAGE = '사용법: 게시판 <번호> 글삭제'
const READ_WHAT = '무엇을 읽습니까?'

function board(
  instanceId: string,
  type: number,
  special = 4,
  flags = NO_FLAGS,
  name = '무한대전 게시판',
): ItemInstance {
  return makeItem(instanceId, name, flags, [], { type, special, keys: ['게시판'] })
}

describe('SP_BOARD', () => {
  it('원본 mtype.h:556 값 4다', () => {
    expect(SP_BOARD).toBe(4)
  })
})

describe('resolveBoard — 해석 순서', () => {
  const rows: {
    note: string
    items: ItemInstance[]
    requireSpecial: boolean
    expected: { ok: true; id: string; board: number } | { ok: false; message: string }
  }[] = [
    // board.c:80-83 — 키워드 일치 물건 없음
    {
      note: '물건 없음',
      items: [],
      requireSpecial: false,
      expected: { ok: false, message: NO_BOARD },
    },
    // board.c:80-83 — 키워드가 다른 물건만 있음
    {
      note: '키워드 불일치',
      items: [makeItem('i-sword', '장검')],
      requireSpecial: false,
      expected: { ok: false, message: NO_BOARD },
    },
    // board.c:114-116 — type이 board_dir 표 밖
    {
      note: 'type 표 밖',
      items: [board('b-1', 99)],
      requireSpecial: false,
      expected: { ok: false, message: INVALID_BOARD },
    },
    // board.c:109-110 — 표 안 type 100 통과
    {
      note: 'type 100',
      items: [board('b-1', 100)],
      requireSpecial: false,
      expected: { ok: true, id: 'b-1', board: 100 },
    },
    // board.c:417-418 — 표 안 type 120 통과(글삭제 해석)
    {
      note: 'type 120 requireSpecial',
      items: [board('b-1', 120)],
      requireSpecial: true,
      expected: { ok: true, id: 'b-1', board: 120 },
    },
    // board.c:411-413 — special ≠ SP_BOARD면 글삭제는 게시판 없음
    {
      note: 'special 0 requireSpecial',
      items: [board('b-1', 100, 0)],
      requireSpecial: true,
      expected: { ok: false, message: NO_BOARD },
    },
    // board.c:422-424 — 글삭제도 type 표 밖은 잘못된 게시판
    {
      note: 'type 117 requireSpecial',
      items: [board('b-1', 117)],
      requireSpecial: true,
      expected: { ok: false, message: INVALID_BOARD },
    },
  ]

  for (const row of rows) {
    it(row.note, () => {
      const result = resolveBoard(makeRoom({ items: row.items }), NO_FLAGS, {
        requireSpecial: row.requireSpecial,
      })
      if (row.expected.ok) {
        expect(result.ok).toBe(true)
        if (result.ok) {
          expect(result.item.instanceId).toBe(row.expected.id)
          expect(result.board).toBe(row.expected.board)
        }
      } else {
        expect(result).toEqual(row.expected)
      }
    })
  }

  it('방 3339 모양(special 7, type 107) — 목록용은 통과, 글삭제용은 게시판 없음(D4)', () => {
    const room = makeRoom({
      roomId: 3339,
      items: [board('b-3339', 107, 7, NO_FLAGS, '은영단 게시판')],
    })
    // board.c:77-83 — 목록은 special을 보지 않는다
    const list = resolveBoard(room, NO_FLAGS, { requireSpecial: false })
    expect(list.ok && list.board).toBe(107)
    // board.c:411-413 — 글삭제만 SP_BOARD를 요구한다
    expect(resolveBoard(room, NO_FLAGS, { requireSpecial: true })).toEqual({
      ok: false,
      message: NO_BOARD,
    })
  })

  it('같은 방 두 게시판(방 3328·3349 모양) — 첫 일치 물건을 쓴다', () => {
    // board.c:408-409 — find_obj(…, "게시판", 1)
    const room = makeRoom({ roomId: 3328, items: [board('b-first', 108), board('b-second', 108)] })
    const result = resolveBoard(room, NO_FLAGS, { requireSpecial: true })
    expect(result.ok && result.item.instanceId).toBe('b-first')
  })

  it('첫 일치가 special 7이면 뒤의 SP_BOARD 게시판을 찾지 않는다', () => {
    // board.c:411 — 첫 일치 물건 하나만 본다
    const room = makeRoom({ items: [board('b-7', 107, 7), board('b-4', 107, 4)] })
    expect(resolveBoard(room, NO_FLAGS, { requireSpecial: true })).toEqual({
      ok: false,
      message: NO_BOARD,
    })
  })

  it('OINVIS 게시판은 PDINVI 없는 관찰자에게 게시판 없음, PDINVI 관찰자에게는 보인다', () => {
    const room = makeRoom({ items: [board('b-inv', 100, 4, flagsHex(OINVIS))] })
    // board.c:77-81 — find_obj의 시야 게이트
    expect(resolveBoard(room, NO_FLAGS, { requireSpecial: false })).toEqual({
      ok: false,
      message: NO_BOARD,
    })
    const seen = resolveBoard(room, flagsHex(PDINVI), { requireSpecial: false })
    expect(seen.ok && seen.board).toBe(100)
  })
})

describe('findBoardItem → checkBoardType — 관찰자 통지를 사이에 두는 두 단계', () => {
  it('물건 찾기는 type을 보지 않는다(통지가 type 검사보다 앞선다)', () => {
    // board.c:105-106 통지 → :109-117 type 검사, :218-219 → :222-230
    const room = makeRoom({ items: [board('b-bad', 99)] })
    const found = findBoardItem(room, NO_FLAGS, { requireSpecial: false })
    expect(found.ok && found.item.instanceId).toBe('b-bad')
    if (found.ok) expect(checkBoardType(found.item)).toEqual({ ok: false, message: INVALID_BOARD })
  })

  it('물건이 없으면 기본 문구는 게시판 없음', () => {
    // board.c:190-192
    expect(findBoardItem(makeRoom(), NO_FLAGS, { requireSpecial: false })).toEqual({
      ok: false,
      message: NO_BOARD,
    })
  })

  it('읽기 경로는 없음 문구를 "무엇을 읽습니까?"로 바꾼다', () => {
    // magic1.c:368-370
    expect(
      findBoardItem(makeRoom(), NO_FLAGS, { requireSpecial: false, notFoundMessage: READ_WHAT }),
    ).toEqual({ ok: false, message: READ_WHAT })
  })

  it('type 116·101은 표 안이다', () => {
    // board.c:33-57 board_dir
    expect(checkBoardType(board('b', 116))).toEqual({ ok: true, board: 116 })
    expect(checkBoardType(board('b', 101))).toEqual({ ok: true, board: 101 })
  })

  it('type 118·119·0은 표 밖이다', () => {
    // board.c:339-341
    for (const type of [118, 119, 0]) {
      expect(checkBoardType(board('b', type))).toEqual({ ok: false, message: INVALID_BOARD })
    }
  })
})

describe('checkDeleteUsage', () => {
  const rows: { number: number; dm: boolean; expected: unknown }[] = [
    // board.c:403-405 — 비-DM의 1번 글삭제는 사용법
    { number: 1, dm: false, expected: { ok: false, message: DELETE_USAGE } },
    // board.c:403 — DM은 1번도 지운다
    { number: 1, dm: true, expected: { ok: true } },
    // board.c:402-403 — 2번 이상은 통과
    { number: 2, dm: false, expected: { ok: true } },
  ]
  for (const row of rows) {
    it(`number ${row.number}, DM ${row.dm}`, () => {
      expect(checkDeleteUsage(row.number, row.dm)).toEqual(row.expected)
    })
  }
})

describe('isDm', () => {
  it('class 12(DM)만 true, SUB_DM 11·CARETAKER 10·일반 0은 false', () => {
    // board.c:359 `class<DM` — SUB_DM은 DM이 아니다
    expect(isDm(12)).toBe(true)
    expect(isDm(11)).toBe(false)
    expect(isDm(10)).toBe(false)
    expect(isDm(0)).toBe(false)
  })
})
