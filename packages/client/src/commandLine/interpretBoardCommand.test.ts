// 게시판 동사 SOV 해석(room-bulletin-boards 스펙 §3.6 해석 표, 계획 Story 8). interpretCommandLine을 거쳐
// 동사 표(oracleVerbTable `게시판`·`써`·`글삭제`·`읽어`)가 고른 handler로 해석되는지 본다.
import { describe, expect, it } from 'vitest'

import { interpretCommandLine } from './interpretCommandLine.js'

describe('interpretCommandLine board verbs', () => {
  it.each([
    // global.c:383 look_board — 인자를 보지 않는다
    ['게시판', { type: 'board:list' }],
    ['아무거나 게시판', { type: 'board:list' }],
    // global.c:381 writeboard — 인자를 보지 않는다
    ['써', { type: 'board:compose' }],
    ['책 써', { type: 'board:compose' }],
  ])('%s', (line, expected) => {
    expect(interpretCommandLine(line)).toEqual({ kind: 'command', command: expected })
  })
})

describe('읽어 board branch (magic1.c:364-373)', () => {
  it.each([
    ['3 읽어', 3],
    ['2 읽어', 2],
    ['999999 읽어', 999999],
  ])('%s reads board post %d', (line, number) => {
    expect(interpretCommandLine(line)).toEqual({
      kind: 'command',
      command: { type: 'board:read', number },
    })
  })

  it.each(['1000000 읽어', '99999999999999999999 읽어'])(
    '%s rejects locally as out of range',
    (line) => {
      // board.c:352
      expect(interpretCommandLine(line)).toEqual({
        kind: 'reject',
        message: '범위에 벗어나는 게시물입니다.',
      })
    },
  )

  // 원본은 val[0] > 1일 때만 게시판으로 간다 — 그 밖은 기존 지목 없는 읽기다.
  it.each(['읽어', '1 읽어', '0 읽어', '-3 읽어'])('%s stays item:read', (line) => {
    expect(interpretCommandLine(line)).toEqual({
      kind: 'command',
      command: { type: 'item:read' },
    })
  })

  it('keeps targeted item reading when an argument is present', () => {
    expect(interpretCommandLine('3 두루마리 읽어')).toEqual({
      kind: 'command',
      command: { type: 'item:read', target: '두루마리' },
    })
  })
})

describe('글삭제 (board.c:402-436)', () => {
  it.each([
    ['게시판 5 글삭제', 5],
    ['게시판 999999 글삭제', 999999],
    // 서버가 클래스로 사용법 거부 또는 DM 처리를 판정한다
    ['게시판 글삭제', 1],
    ['게시판 1 글삭제', 1],
  ])('%s deletes board post %d', (line, number) => {
    expect(interpretCommandLine(line)).toEqual({
      kind: 'command',
      command: { type: 'board:delete', number },
    })
  })

  it.each(['글삭제', '책 3 글삭제', '책 글삭제', '책 게시판 5 글삭제'])(
    '%s rejects locally with the usage',
    (line) => {
      // board.c:404
      expect(interpretCommandLine(line)).toEqual({
        kind: 'reject',
        message: '사용법: 게시판 <번호> 글삭제',
      })
    },
  )

  it.each([
    '게시판 0 글삭제',
    '게시판 -2 글삭제',
    '게시판 1000000 글삭제',
    '게시판 99999999999999999999 글삭제',
  ])('%s rejects locally as out of range', (line) => {
    // board.c:434
    expect(interpretCommandLine(line)).toEqual({
      kind: 'reject',
      message: '범위에 벗어나는 게시물입니다.',
    })
  })
})
