import { describe, it, expect } from 'vitest'
import {
  BOARD_TITLE_MAX_BYTES,
  BOARD_LINE_MAX_BYTES,
  BOARD_MAX_LINES,
  BOARD_LIST_LIMIT,
  BOARD_NUMBER_MAX,
  BOARD_TYPES,
  BOARD_TEXT,
  boardTitleSchema,
  boardLineSchema,
  boardListCommandSchema,
  boardComposeCommandSchema,
  boardPostCommandSchema,
  boardReadCommandSchema,
  boardDeleteCommandSchema,
} from '../index.js'

/**
 * 게시판 명령 스키마(room-bulletin-boards 스펙 §3.2·D3·D4·D10). 원문 문구는 원본
 * `board.c`·`magic1.c:364-375`(iconv -f euc-kr)와 대조하고, 기대값은 리터럴로 적는다.
 */

const HANGUL = '가'

describe('게시판 상한 상수', () => {
  it.each([
    ['BOARD_TITLE_MAX_BYTES', BOARD_TITLE_MAX_BYTES, 40],
    ['BOARD_LINE_MAX_BYTES', BOARD_LINE_MAX_BYTES, 255],
    ['BOARD_MAX_LINES', BOARD_MAX_LINES, 100],
    ['BOARD_LIST_LIMIT', BOARD_LIST_LIMIT, 100],
    ['BOARD_NUMBER_MAX', BOARD_NUMBER_MAX, 999999],
  ])('%s = %i', (_name, actual, expected) => {
    expect(actual).toBe(expected)
  })
})

describe('BOARD_TYPES(board.c:33-57 board_dir 표)', () => {
  it.each([
    [100], // board.c:38 info
    [101], // board.c:39 family1
    [108], // board.c:46 family8
    [115], // board.c:53 family15
    [116], // board.c:54 family
    [120], // board.c:55 user
  ])('%i를 담는다', (type) => {
    expect(BOARD_TYPES.has(type)).toBe(true)
  })

  it.each([[0], [99], [117], [118], [119], [121], [-1]])('%i를 담지 않는다', (type) => {
    expect(BOARD_TYPES.has(type)).toBe(false)
  })

  it('100…116과 120의 18개다', () => {
    const expected = [
      100, 101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 112, 113, 114, 115, 116, 120,
    ]
    expect([...BOARD_TYPES].sort((a, b) => a - b)).toEqual(expected)
    expect(BOARD_TYPES.size).toBe(18)
  })
})

describe('원문 문구 표(board.c·magic1.c)', () => {
  const rows: { line: string; actual: string; expected: string }[] = [
    // board.c:81
    { line: 'board.c:81', actual: BOARD_TEXT.noBoard, expected: '이곳에는 게시판이 없습니다.' },
    // board.c:191
    { line: 'board.c:191', actual: BOARD_TEXT.noBoard, expected: '이곳에는 게시판이 없습니다.' },
    // board.c:412
    { line: 'board.c:412', actual: BOARD_TEXT.noBoard, expected: '이곳에는 게시판이 없습니다.' },
    // board.c:115
    { line: 'board.c:115', actual: BOARD_TEXT.invalidBoard, expected: '잘못된 게시판입니다.' },
    // board.c:126
    { line: 'board.c:126', actual: BOARD_TEXT.noPosts, expected: '등록된 게시물이 없습니다.' },
    // board.c:141
    {
      line: 'board.c:141',
      actual: BOARD_TEXT.listHeader,
      expected: ' 번호 올린이       날짜  줄수 조회 제목',
    },
    // board.c:249
    { line: 'board.c:249', actual: BOARD_TEXT.titlePrompt, expected: '제목: ' },
    // board.c:258
    { line: 'board.c:258', actual: BOARD_TEXT.cancelled, expected: '게시물 작성을 취소합니다.' },
    // board.c:281
    { line: 'board.c:281', actual: BOARD_TEXT.cancelled, expected: '게시물 작성을 취소합니다.' },
    // board.c:266
    {
      line: 'board.c:266',
      actual: BOARD_TEXT.composeGuide,
      expected: '게시물을 작성합니다. 끝내시려면 행의 처음에 [.]을 입력하십시요.',
    },
    // board.c:267
    {
      line: 'board.c:267',
      actual: BOARD_TEXT.composeCancelGuide,
      expected: '중간에 취소하시려면 행의 처음에 [!!]를 입력하십시요.',
    },
    // board.c:309
    { line: 'board.c:309', actual: BOARD_TEXT.posted, expected: '게시물이 등록되었습니다.' },
    // magic1.c:369
    { line: 'magic1.c:369', actual: BOARD_TEXT.readWhat, expected: '무엇을 읽습니까?' },
    // board.c:352
    {
      line: 'board.c:352',
      actual: BOARD_TEXT.outOfRange,
      expected: '범위에 벗어나는 게시물입니다.',
    },
    // board.c:360
    { line: 'board.c:360', actual: BOARD_TEXT.deletedPost, expected: '삭제된 게시물입니다.' },
    // board.c:404
    {
      line: 'board.c:404',
      actual: BOARD_TEXT.deleteUsage,
      expected: '사용법: 게시판 <번호> 글삭제',
    },
    // board.c:441
    {
      line: 'board.c:441',
      actual: BOARD_TEXT.noPermission,
      expected: '당신에게는 삭제할 권한이 없습니다.',
    },
    // board.c:448
    { line: 'board.c:448', actual: BOARD_TEXT.deleted, expected: '게시물이 삭제되었습니다.' },
    // board.c:451
    {
      line: 'board.c:451',
      actual: BOARD_TEXT.restored,
      expected: '삭제된 게시물을 복구하였습니다.',
    },
    // 포트 문구 — 글 줄 수 상한(D10)
    {
      line: 'port:tooLong',
      actual: BOARD_TEXT.tooLong,
      expected: '게시물이 너무 깁니다. 줄 처음에 [.]을 치면 등록합니다.',
    },
    // 포트 문구 — 캐릭터별 직렬 레인 가득 참
    {
      line: 'port:busy',
      actual: BOARD_TEXT.busy,
      expected: '게시판 일을 보고 있습니다. 잠시 후 다시 하세요.',
    },
  ]

  it.each(rows)('$line → $expected', ({ actual, expected }) => {
    expect(actual).toBe(expected)
  })

  it('문구 키는 원문 16개 + 포트 2개다', () => {
    expect(Object.keys(BOARD_TEXT)).toHaveLength(18)
  })
})

describe('boardTitleSchema', () => {
  const parses = (title: string) => boardTitleSchema.safeParse(title).success

  it.each([
    ['1바이트', 'a'],
    ['ASCII 40자(40바이트)', 'a'.repeat(40)],
    ['한글 20자(40바이트)', HANGUL.repeat(20)],
    ['앞뒤 공백', '  제목  '],
  ])('%s를 통과시킨다', (_name, title) => {
    expect(parses(title)).toBe(true)
  })

  it.each([
    ['0바이트', ''],
    ['ASCII 41자(41바이트)', 'a'.repeat(41)],
    ['한글 20자 + ASCII 1자(41바이트)', HANGUL.repeat(20) + 'a'],
    ['벨 제어문자', 'a\u0007b'],
    ['줄 구분자 U+2028', 'a\u2028b'],
  ])('%s를 거부한다', (_name, title) => {
    expect(parses(title)).toBe(false)
  })
})

describe('boardLineSchema', () => {
  const parses = (line: string) => boardLineSchema.safeParse(line).success

  it.each([
    ['빈 줄', ''],
    ['ASCII 255자(255바이트)', 'a'.repeat(255)],
    ["'a' + 한글 127자(255바이트)", 'a' + HANGUL.repeat(127)],
    ['앞뒤 공백', '  들여쓰기  '],
  ])('%s를 통과시킨다', (_name, line) => {
    expect(parses(line)).toBe(true)
  })

  it.each([
    ['ASCII 256자(256바이트)', 'a'.repeat(256)],
    ['한글 128자(256바이트)', HANGUL.repeat(128)],
    ['벨 제어문자', 'a\u0007b'],
    ['줄 구분자 U+2028', 'a\u2028b'],
  ])('%s를 거부한다', (_name, line) => {
    expect(parses(line)).toBe(false)
  })
})

describe('board:post', () => {
  const parses = (cmd: unknown) => boardPostCommandSchema.safeParse(cmd).success
  const post = (lines: string[], title = '제목') => ({ type: 'board:post', title, lines })
  const many = (n: number) => Array.from({ length: n }, () => '줄')

  it.each([
    ['lines 0개', post([])],
    ['lines 100개', post(many(100))],
    ['빈 줄 포함', post(['', '본문', ''])],
    ['255바이트 줄', post(['a'.repeat(255)])],
    ['제목 한글 20자(40바이트)', post([], HANGUL.repeat(20))],
    ['제목 앞뒤 공백', post([], ' 제목 ')],
  ])('%s를 통과시킨다', (_name, cmd) => {
    expect(parses(cmd)).toBe(true)
  })

  it.each([
    ['lines 101개', post(many(101))],
    ['256바이트 줄', post(['짧은 줄', 'a'.repeat(256)])],
    ['줄 금지 문자', post(['a\u0007'])],
    ['제목 0바이트', post([], '')],
    ['제목 41바이트', post([], HANGUL.repeat(20) + 'a')],
    ['제목 금지 문자', post([], '제\u0007목')],
    ['title 누락', { type: 'board:post', lines: [] }],
    ['lines 누락', { type: 'board:post', title: '제목' }],
  ])('%s를 거부한다', (_name, cmd) => {
    expect(parses(cmd)).toBe(false)
  })

  it('id를 선택으로 받는다', () => {
    expect(parses({ ...post([]), id: 'c1' })).toBe(true)
  })

  it('모르는 키를 거부한다', () => {
    expect(parses({ ...post([]), extra: 1 })).toBe(false)
  })
})

describe('board:read', () => {
  const parses = (cmd: unknown) => boardReadCommandSchema.safeParse(cmd).success

  it.each([[2], [999999]])('number %i를 통과시킨다', (number) => {
    expect(parses({ type: 'board:read', number })).toBe(true)
  })

  it.each([[1], [0], [-1], [1000000], [2.5]])('number %d를 거부한다', (number) => {
    expect(parses({ type: 'board:read', number })).toBe(false)
  })

  it('number 누락·문자열을 거부한다', () => {
    expect(parses({ type: 'board:read' })).toBe(false)
    expect(parses({ type: 'board:read', number: '3' })).toBe(false)
  })

  it('id를 선택으로 받고 모르는 키를 거부한다', () => {
    expect(parses({ type: 'board:read', number: 3, id: 'c2' })).toBe(true)
    expect(parses({ type: 'board:read', number: 3, extra: 1 })).toBe(false)
  })
})

describe('board:delete', () => {
  const parses = (cmd: unknown) => boardDeleteCommandSchema.safeParse(cmd).success

  it.each([[1], [2], [999999]])('number %i를 통과시킨다', (number) => {
    expect(parses({ type: 'board:delete', number })).toBe(true)
  })

  it.each([[0], [-1], [1000000], [1.5]])('number %d를 거부한다', (number) => {
    expect(parses({ type: 'board:delete', number })).toBe(false)
  })

  it('number 누락을 거부한다', () => {
    expect(parses({ type: 'board:delete' })).toBe(false)
  })

  it('id를 선택으로 받고 모르는 키를 거부한다', () => {
    expect(parses({ type: 'board:delete', number: 5, id: 'c3' })).toBe(true)
    expect(parses({ type: 'board:delete', number: 5, extra: 1 })).toBe(false)
  })
})

describe.each([
  ['board:list', boardListCommandSchema],
  ['board:compose', boardComposeCommandSchema],
] as const)('%s', (type, schema) => {
  const parses = (cmd: unknown) => schema.safeParse(cmd).success

  it('type만 있으면 통과시킨다', () => {
    expect(parses({ type })).toBe(true)
  })

  it('id를 선택으로 받는다', () => {
    expect(parses({ type, id: 'c4' })).toBe(true)
  })

  it('모르는 키를 거부한다', () => {
    expect(parses({ type, number: 3 })).toBe(false)
  })
})
