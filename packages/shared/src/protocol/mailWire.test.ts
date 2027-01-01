import { describe, it, expect } from 'vitest'
import { clientCommandSchema, serverEventSchema } from '../index.js'

/**
 * 우편 명령·이벤트의 와이어 등록(post-office-mail Story 2, G5). 개별 스키마 규칙은
 * mailCommands.test.ts·mailEvents.test.ts가 맡고, 여기서는 판별 유니온이 우편 type을
 * 알아보고 그 규칙을 그대로 적용하는지만 본다.
 */

const LINE_80_BYTES = 'a'.repeat(80)
const parsesCommand = (command: unknown) => clientCommandSchema.safeParse(command).success
const parsesEvent = (event: unknown) => serverEventSchema.safeParse(event).success

describe('clientCommandSchema — 우편 명령', () => {
  it.each([
    { type: 'mail:compose' },
    { type: 'mail:compose', recipient: '철수', id: 'c1' },
    { type: 'mail:send', recipient: '철수', lines: ['안녕', ''] },
    { type: 'mail:read' },
    { type: 'mail:delete', id: 'd1' },
  ])('$type 명령을 통과시킨다', (command) => {
    expect(parsesCommand(command)).toBe(true)
  })

  it('80바이트 줄이 든 mail:send를 거부한다', () => {
    expect(parsesCommand({ type: 'mail:send', recipient: '철수', lines: [LINE_80_BYTES] })).toBe(
      false,
    )
  })

  it('받는 사람이 빈 문자열인 mail:compose를 거부한다', () => {
    expect(parsesCommand({ type: 'mail:compose', recipient: '' })).toBe(false)
  })
})

describe('serverEventSchema — 우편 이벤트', () => {
  it.each([
    { type: 'mail:composing', recipient: '철수' },
    { type: 'mail:sent' },
    { type: 'mail:letters', letters: [{ id: 'l1', sender: '철수', sentAt: 0, lines: ['안녕'] }] },
    { type: 'mail:deleted' },
    { type: 'mail:waiting' },
  ])('$type 이벤트를 통과시킨다', (event) => {
    expect(parsesEvent(event)).toBe(true)
  })

  it('편지가 0통인 mail:letters를 거부한다', () => {
    expect(parsesEvent({ type: 'mail:letters', letters: [] })).toBe(false)
  })
})
