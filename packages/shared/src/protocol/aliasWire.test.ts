import { describe, it, expect } from 'vitest'
import { clientCommandSchema, serverEventSchema } from '../index.js'

/**
 * 줄임말 명령 3종과 줄임말 표 이벤트의 와이어 등록(command-aliases 스펙 §3.2·D4·D5). 개별 스키마 규칙은
 * aliasCommands.test.ts·aliasEvents.test.ts가 담당하고, 여기서는 판별 유니온이 type을 아는지만 본다.
 */

const commandParses = (command: unknown) => clientCommandSchema.safeParse(command).success
const eventParses = (event: unknown) => serverEventSchema.safeParse(event).success

describe('clientCommandSchema — 줄임말 명령', () => {
  it.each([
    { type: 'alias:list', purpose: 'show' },
    { type: 'alias:list', purpose: 'sync', id: 'c1' },
    { type: 'alias:define', name: 'ㄱ', body: '공 $1 때려' },
    { type: 'alias:delete', name: 'ㄱ' },
  ])('$type을 통과시킨다', (command) => {
    expect(commandParses(command)).toBe(true)
  })

  it('이름 15바이트 alias:define을 거부한다', () => {
    expect(commandParses({ type: 'alias:define', name: 'abcdefghijklmno', body: '공' })).toBe(false)
  })

  it('purpose 없는 alias:list를 거부한다', () => {
    expect(commandParses({ type: 'alias:list' })).toBe(false)
  })
})

describe('serverEventSchema — 줄임말 표 이벤트', () => {
  it.each(['sync', 'list', 'set', 'deleted'])('alias:table reason %s를 통과시킨다', (reason) => {
    expect(
      eventParses({ type: 'alias:table', reason, entries: [{ name: 'ㄱ', body: '공' }] }),
    ).toBe(true)
  })

  it('모르는 reason을 거부한다', () => {
    expect(eventParses({ type: 'alias:table', reason: 'cleared', entries: [] })).toBe(false)
  })
})
