import { describe, it, expect } from 'vitest'
import type { z } from 'zod'
import {
  groupFollowCommandSchema,
  groupListCommandSchema,
  groupLoseCommandSchema,
  groupSayCommandSchema,
} from './groupCommands.js'
import { CHAT_TEXT_MAX, COMMAND_ORDINAL_MAX, COMMAND_TARGET_MAX } from './payloads.js'

/** 추종·그룹 명령 스키마(follow-group-commands 스펙 §3.4) — 형식만 본다. 관계·게이트 판정은 서버 몫이다. */

const accepts = (schema: z.ZodType, value: unknown) => schema.safeParse(value).success

// 이름·서수 지목 규칙은 두 명령이 같다(item:give 지목 형태).
describe.each([
  ['group:follow', groupFollowCommandSchema],
  ['group:lose', groupLoseCommandSchema],
] as const)('%s 지목', (type, schema) => {
  it.each([
    ['1자', '가', true],
    ['상한 32자', '가'.repeat(COMMAND_TARGET_MAX), true],
    ['33자', '가'.repeat(COMMAND_TARGET_MAX + 1), false],
    ['빈 문자열', '', false],
    ['숫자', 1, false],
    ['null', null, false],
  ])('target %s → %s', (_name, target, expected) => {
    expect(accepts(schema, { type, target })).toBe(expected)
  })

  it.each([
    [0, false],
    [1, true],
    [COMMAND_ORDINAL_MAX, true],
    [COMMAND_ORDINAL_MAX + 1, false],
    [1.5, false],
    [null, false],
  ])('ordinal %s → %s', (ordinal, expected) => {
    expect(accepts(schema, { type, target: '가람', ordinal })).toBe(expected)
  })

  it('id를 그대로 싣는다', () => {
    const command = { type, target: '가람', ordinal: 2, id: 'g1' }
    expect(schema.parse(command)).toEqual(command)
  })

  it('여분 키와 다른 type을 거부한다', () => {
    expect(accepts(schema, { type, target: '가람', extra: 1 })).toBe(false)
    expect(accepts(schema, { type: 'group:other', target: '가람' })).toBe(false)
  })
})

describe('groupFollowCommandSchema', () => {
  it("자기 자신을 가리키는 '나'도 받는다(판정은 서버)", () => {
    expect(accepts(groupFollowCommandSchema, { type: 'group:follow', target: '나' })).toBe(true)
  })

  it('target이 없으면 거부한다', () => {
    expect(accepts(groupFollowCommandSchema, { type: 'group:follow' })).toBe(false)
    expect(accepts(groupFollowCommandSchema, { type: 'group:follow', ordinal: 1 })).toBe(false)
  })
})

describe('groupLoseCommandSchema', () => {
  it('target 없이 대장 떠나기로 받는다', () => {
    expect(accepts(groupLoseCommandSchema, { type: 'group:lose' })).toBe(true)
    expect(accepts(groupLoseCommandSchema, { type: 'group:lose', id: 'g1' })).toBe(true)
  })

  it('target 없이 ordinal만 실으면 ordinal 자리에서 거부한다', () => {
    const result = groupLoseCommandSchema.safeParse({ type: 'group:lose', ordinal: 2 })
    expect(result.success).toBe(false)
    expect(result.error?.issues.map(({ path }) => path)).toEqual([['ordinal']])
  })
})

describe('groupListCommandSchema', () => {
  it('인자 없이 받고 여분 키는 거부한다', () => {
    expect(accepts(groupListCommandSchema, { type: 'group:list' })).toBe(true)
    expect(accepts(groupListCommandSchema, { type: 'group:list', id: 'g1' })).toBe(true)
    expect(accepts(groupListCommandSchema, { type: 'group:list', target: '가람' })).toBe(false)
  })
})

describe('groupSayCommandSchema', () => {
  it.each([
    ['빈 문자열(서버가 G1을 G2보다 먼저 판정)', '', true],
    ['보통 본문', '모여', true],
    ['상한 길이', 'a'.repeat(CHAT_TEXT_MAX), true],
    ['상한 + 1', 'a'.repeat(CHAT_TEXT_MAX + 1), false],
    ['null', null, false],
    ['누락', undefined, false],
  ])('text %s', (_name, text, expected) => {
    expect(accepts(groupSayCommandSchema, { type: 'group:say', text })).toBe(expected)
  })

  it('제어문자가 든 본문도 받는다 — chat:global처럼 정규화는 서버가 한다', () => {
    expect(accepts(groupSayCommandSchema, { type: 'group:say', text: '안\n녕' })).toBe(true)
  })

  it('여분 키를 거부한다', () => {
    expect(
      accepts(groupSayCommandSchema, { type: 'group:say', text: '모여', channel: 'say' }),
    ).toBe(false)
  })
})
