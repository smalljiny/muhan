import { describe, it, expect } from 'vitest'
import { clientCommandSchema } from './commands.js'
import { serverEventSchema } from './events.js'
import { HELP_COMMAND_NO, HELP_LINES_MAX, HELP_LINE_LENGTH_MAX } from './helpDocs.js'

/**
 * 도움말(원본 help, command4.c:118)·환영(welcome, command4.c:212) 와이어 계약 테스트
 * (help-welcome-commands 스펙 §3.3).
 *
 * help는 topic(빈 문자열 = 인자 없음)과 클라이언트 동사 표가 고른 handler(없으면 null)를 싣고, welcome은 상관 키
 * id만 싣는다. 결과는 줄 배열 하나이며 줄 수·줄 길이 상한을 둔다.
 */
function acceptsCommand(command: Record<string, unknown>): boolean {
  return clientCommandSchema.safeParse(command).success
}

function acceptsEvent(event: Record<string, unknown>): boolean {
  return serverEventSchema.safeParse(event).success
}

describe('clientCommandSchema (info:query help·welcome)', () => {
  it.each([
    { type: 'info:query', action: 'help', topic: '', handler: null },
    { type: 'info:query', action: 'help', topic: '말', handler: 'say', id: 'q1' },
    { type: 'info:query', action: 'welcome' },
  ])('유효한 명령을 받는다: %o', (command) => {
    expect(acceptsCommand(command)).toBe(true)
  })

  it.each([
    [
      '추가 키 target',
      { type: 'info:query', action: 'help', topic: '', handler: null, target: 'x' },
    ],
    ['topic 33자', { type: 'info:query', action: 'help', topic: '가'.repeat(33), handler: null }],
    ['handler 빈 문자열', { type: 'info:query', action: 'help', topic: '말', handler: '' }],
    ['handler 33자', { type: 'info:query', action: 'help', topic: '말', handler: 'a'.repeat(33) }],
    ['welcome에 topic', { type: 'info:query', action: 'welcome', topic: '' }],
  ])('거부한다: %s', (_label, command) => {
    expect(acceptsCommand(command)).toBe(false)
  })
})

describe('serverEventSchema (info:result help·welcome)', () => {
  it.each(['help', 'welcome'])('%s 결과의 줄 배열(탭·빈 줄 포함)을 받는다', (action) => {
    expect(acceptsEvent({ type: 'info:result', action, lines: ['\t가', '', '나  '] })).toBe(true)
    expect(acceptsEvent({ type: 'info:result', action, lines: [] })).toBe(true)
  })

  it.each(['help', 'welcome'])('%s 결과는 상한까지 받는다', (action) => {
    const lines = Array.from({ length: HELP_LINES_MAX }, () => 'a'.repeat(HELP_LINE_LENGTH_MAX))
    expect(acceptsEvent({ type: 'info:result', action, lines })).toBe(true)
  })

  it.each(['help', 'welcome'])('%s 결과의 줄 201개·201자 줄·추가 키를 거부한다', (action) => {
    const tooMany = Array.from({ length: 201 }, () => '')
    expect(acceptsEvent({ type: 'info:result', action, lines: tooMany })).toBe(false)
    expect(acceptsEvent({ type: 'info:result', action, lines: ['a'.repeat(201)] })).toBe(false)
    expect(acceptsEvent({ type: 'info:result', action, lines: [], correlationId: 'q1' })).toBe(
      false,
    )
  })
})

describe('상한 상수', () => {
  it('줄 수·줄 길이 상한은 200이다', () => {
    expect(HELP_LINES_MAX).toBe(200)
    expect(HELP_LINE_LENGTH_MAX).toBe(200)
  })
})

describe('HELP_COMMAND_NO (원본 cmdlist handler → cmdno)', () => {
  it.each([
    ['help', 14], // global.c:272
    ['welcome', 61], // global.c:337
    ['talk', 56], // global.c:327
    ['vote', 79], // global.c:363
    ['pfinger', 80], // global.c:364
    ['family_talk', 148], // global.c:447
    ['special', -2], // global.c:555 — 눌러·밀어(handler 0 → special_cmd)
  ])('%s → %i', (handler, cmdno) => {
    expect(HELP_COMMAND_NO[handler]).toBe(cmdno)
  })

  it('키는 cmdlist 활성 handler 175개다', () => {
    expect(Object.keys(HELP_COMMAND_NO)).toHaveLength(175)
  })

  it('프로토타입 이름은 자기 키가 아니다', () => {
    expect(Object.hasOwn(HELP_COMMAND_NO, '__proto__')).toBe(false)
    expect(Object.hasOwn(HELP_COMMAND_NO, 'constructor')).toBe(false)
  })
})
