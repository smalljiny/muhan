import { describe, it, expect } from 'vitest'
import { fingerResultEventSchema, serverEventSchema } from './index.js'

/** 사용자정보 결과 이벤트(user-finger-lookup 스펙 §3.6) — 상태 통지라 correlationId가 없다. */

const result = (over: Record<string, unknown> = {}) => ({
  type: 'finger:result',
  name: '철수',
  race: 1,
  class: 4,
  presence: { kind: 'online' },
  mail: { kind: 'none' },
  ...over,
})
const parses = (event: unknown) => fingerResultEventSchema.safeParse(event).success

describe('finger:result', () => {
  const presences = [
    { kind: 'online' },
    { kind: 'offline', lastSeenAt: 0 },
    { kind: 'offline', lastSeenAt: 1_800_000_000_000 },
    { kind: 'offline', lastSeenAt: null },
  ]
  const mails = [{ kind: 'none' }, { kind: 'arrived', at: 0 }, null]
  const combinations = presences.flatMap((presence) => mails.map((mail) => ({ presence, mail })))

  it.each(combinations)('presence $presence · mail $mail 조합을 받는다', (over) => {
    const event = result(over)
    expect(fingerResultEventSchema.parse(event)).toEqual(event)
    expect(serverEventSchema.parse(event)).toEqual(event)
  })

  it.each([
    [0, false],
    [1, true],
    [40, true],
    [41, false],
  ])('name %i자 → %s', (length, expected) => {
    expect(parses(result({ name: '가'.repeat(length) }))).toBe(expected)
  })

  it('이름 금지 문자가 든 저장 이름도 받는다(길이만 본다, #338)', () => {
    expect(parses(result({ name: '철\u200d수' }))).toBe(true)
  })

  it.each([
    ['모르는 키', { extra: 1 }],
    ['상관 키', { correlationId: 'cmd-1' }],
    ['presence 누락', { presence: undefined }],
    ['presence null', { presence: null }],
    ['모르는 presence kind', { presence: { kind: 'away' } }],
    ['online에 lastSeenAt', { presence: { kind: 'online', lastSeenAt: 0 } }],
    ['offline의 lastSeenAt 누락', { presence: { kind: 'offline' } }],
    ['음수 lastSeenAt', { presence: { kind: 'offline', lastSeenAt: -1 } }],
    ['소수 lastSeenAt', { presence: { kind: 'offline', lastSeenAt: 1.5 } }],
    ['mail 누락', { mail: undefined }],
    ['모르는 mail kind', { mail: { kind: 'read' } }],
    ['none에 at', { mail: { kind: 'none', at: 0 } }],
    ['arrived의 at 누락', { mail: { kind: 'arrived' } }],
    ['arrived의 null at', { mail: { kind: 'arrived', at: null } }],
    ['음수 at', { mail: { kind: 'arrived', at: -1 } }],
    ['소수 at', { mail: { kind: 'arrived', at: 0.5 } }],
    ['소수 race', { race: 1.5 }],
    ['소수 class', { class: 1.5 }],
  ])('%s을(를) 거부한다', (_name, over) => {
    expect(parses(result(over))).toBe(false)
    expect(serverEventSchema.safeParse(result(over)).success).toBe(false)
  })
})
