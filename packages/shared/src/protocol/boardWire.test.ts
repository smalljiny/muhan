import { describe, it, expect } from 'vitest'
import { clientCommandSchema, serverEventSchema } from '../index.js'

/**
 * 게시판 명령·이벤트의 와이어 등록(room-bulletin-boards Story 2, G5). 개별 스키마 규칙은
 * boardCommands.test.ts·boardEvents.test.ts가 맡고, 여기서는 판별 유니온이 게시판 type을
 * 알아보고 대표 페이로드를 그대로 돌려주는지, 그 규칙을 그대로 적용하는지만 본다.
 */

const parsesCommand = (value: unknown) => clientCommandSchema.safeParse(value).success
const parsesEvent = (value: unknown) => serverEventSchema.safeParse(value).success

const ENTRY = {
  number: 2,
  author: '철수',
  postedAt: 0,
  lineCount: 1,
  readnum: 3,
  title: '안녕하세요',
}

describe('clientCommandSchema — 게시판 명령', () => {
  it.each([
    { type: 'board:list' },
    { type: 'board:list', id: 'l1' },
    { type: 'board:compose', id: 'c1' },
    { type: 'board:post', title: '제목', lines: ['첫 줄', ''], id: 'p1' },
    { type: 'board:post', title: '빈 글', lines: [] },
    { type: 'board:read', number: 2 },
    { type: 'board:delete', number: 1, id: 'd1' },
  ])('$type 명령을 받아 입력과 같은 값으로 돌려준다', (command) => {
    const result = clientCommandSchema.safeParse(command)
    expect(result.success).toBe(true)
    expect(result.data).toEqual(command)
  })

  it('번호 1인 board:read를 거부한다', () => {
    expect(parsesCommand({ type: 'board:read', number: 1 })).toBe(false)
  })

  it('제목이 빈 board:post를 거부한다', () => {
    expect(parsesCommand({ type: 'board:post', title: '', lines: [] })).toBe(false)
  })

  it('모르는 board:* 명령 type을 거부한다', () => {
    expect(parsesCommand({ type: 'board:edit' })).toBe(false)
  })
})

describe('serverEventSchema — 게시판 이벤트', () => {
  it.each([
    { type: 'board:listing', entries: [] },
    { type: 'board:listing', entries: [ENTRY, { ...ENTRY, number: 3, readnum: -1 }] },
    { type: 'board:composing' },
    { type: 'board:posted' },
    { type: 'board:article', ...ENTRY, lines: ['안녕', ''] },
    { type: 'board:deleted' },
    { type: 'board:observed', actor: '영희', action: 'list' },
    { type: 'board:observed', actor: '영희', action: 'write' },
    { type: 'board:observed', actor: '영희', action: 'read' },
  ])('$type 이벤트를 받아 입력과 같은 값으로 돌려준다', (event) => {
    const result = serverEventSchema.safeParse(event)
    expect(result.success).toBe(true)
    expect(result.data).toEqual(event)
  })

  it('행동이 delete인 board:observed를 거부한다', () => {
    expect(parsesEvent({ type: 'board:observed', actor: '영희', action: 'delete' })).toBe(false)
  })

  it.each([true, false])('restored %s가 붙은 board:deleted를 거부한다', (restored) => {
    expect(parsesEvent({ type: 'board:deleted', restored })).toBe(false)
  })

  it('correlationId가 붙은 board:posted를 거부한다', () => {
    expect(parsesEvent({ type: 'board:posted', correlationId: 'p1' })).toBe(false)
  })

  it('모르는 board:* 이벤트 type을 거부한다', () => {
    expect(parsesEvent({ type: 'board:edited' })).toBe(false)
  })
})
