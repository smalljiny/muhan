import { describe, expect, it } from 'vitest'
import {
  FAMILY_COMMAND_SCHEMAS,
  familyApplyCommandSchema,
  familyApproveCommandSchema,
  familyExpelCommandSchema,
  familyJoinOpenCommandSchema,
  familyLeaveCommandSchema,
  familyLeaveOpenCommandSchema,
  familyListCommandSchema,
  familyMembersCommandSchema,
  familyNewsCommandSchema,
  familyNewsWriteCommandSchema,
  familySayCommandSchema,
  familyWarCommandSchema,
  familyWhoCommandSchema,
} from './familyCommands.js'
import { CHARACTER_NAME_MAX } from './payloads.js'

/** 패거리 명령 스키마(family-guild-membership 스펙 §3.6) — 형식만 본다. 자격·대상 판정은 서버 몫이다. */

const CASES = [
  [familyJoinOpenCommandSchema, { type: 'family:joinOpen' }],
  [familyApplyCommandSchema, { type: 'family:apply', name: '낭인' }],
  [familyApproveCommandSchema, { type: 'family:approve', target: '철수' }],
  [familyLeaveOpenCommandSchema, { type: 'family:leaveOpen' }],
  [familyLeaveCommandSchema, { type: 'family:leave' }],
  [familyExpelCommandSchema, { type: 'family:expel', target: '철수' }],
  [familyWhoCommandSchema, { type: 'family:who', target: '철수' }],
  [familyMembersCommandSchema, { type: 'family:members' }],
  [familyListCommandSchema, { type: 'family:list' }],
  [familySayCommandSchema, { type: 'family:say', text: '안녕' }],
  [familyNewsCommandSchema, { type: 'family:news', action: 'read' }],
  [familyNewsWriteCommandSchema, { type: 'family:newsWrite', lines: ['모여라'] }],
  [familyWarCommandSchema, { type: 'family:war', target: '낭인' }],
] as const

it('묶음은 열셋 스키마를 빠짐없이 순서대로 싣는다', () => {
  expect(FAMILY_COMMAND_SCHEMAS).toEqual(CASES.map(([schema]) => schema))
})

describe.each(CASES.map(([schema, command]) => ({ schema, command })))(
  '$command.type',
  ({ schema, command }) => {
    it.each([
      ['id 없음', {}],
      ['id 있음', { id: 'f1' }],
    ])('%s → 입력과 같은 값으로 돌려준다', (_name, over) => {
      expect(schema.parse({ ...command, ...over })).toEqual({ ...command, ...over })
    })

    it.each([
      ['여분 키', { extra: 1 }],
      ['문자열이 아닌 id', { id: 1 }],
    ])('%s를 거부한다', (_name, over) => {
      expect(schema.safeParse({ ...command, ...over }).success).toBe(false)
    })
  },
)

// 빈 이름은 두목 판정이 먼저인 허가·추방만 받는다(A1·X1). 패거리누구는 이름이 없으면 target을 뺀다.
describe.each([
  { schema: familyApproveCommandSchema, type: 'family:approve', empty: true, missing: false },
  { schema: familyExpelCommandSchema, type: 'family:expel', empty: true, missing: false },
  { schema: familyWhoCommandSchema, type: 'family:who', empty: false, missing: true },
])('$type 대상 이름', ({ schema, type, empty, missing }) => {
  it.each([
    ['0자', { target: '' }, empty],
    ['40자', { target: '가'.repeat(CHARACTER_NAME_MAX) }, true],
    ['41자', { target: '가'.repeat(CHARACTER_NAME_MAX + 1) }, false],
    ['없음', {}, missing],
  ])('%s', (_name, payload, expected) => {
    expect(schema.safeParse({ type, ...payload }).success).toBe(expected)
  })
})

it('family:apply는 15바이트 패거리 이름을 거부한다', () => {
  const name = `${'가'.repeat(7)}a`
  expect(familyApplyCommandSchema.safeParse({ type: 'family:apply', name }).success).toBe(false)
})
