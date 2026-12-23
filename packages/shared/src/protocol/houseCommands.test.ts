import { describe, it, expect } from 'vitest'
import { HOUSE_COMMAND_SCHEMAS, houseInviteCommandSchema } from './houseCommands.js'
import { CHARACTER_NAME_MAX } from './payloads.js'

/** 초대 명령 스키마(private-house-invite 스펙 §3.4). */

const invite = (over: object = {}) => ({ type: 'house:invite', target: '가람', ...over })

describe('house:invite', () => {
  it.each([
    ['이름', {}],
    ['빈 이름 — 명단 보기다', { target: '' }],
    ['상한 길이 이름', { target: '가'.repeat(CHARACTER_NAME_MAX) }],
    ['금지 문자가 든 이름 — 서버가 원본 문구로 거부한다', { target: '가\u202e람' }],
    ['상관 키', { id: 'h1' }],
  ])('받는다: %s', (_name, over) => {
    expect(houseInviteCommandSchema.parse(invite(over))).toEqual(invite(over))
  })

  it('상한은 40자다', () => {
    expect(houseInviteCommandSchema.safeParse(invite({ target: '가'.repeat(40) })).success).toBe(
      true,
    )
    expect(houseInviteCommandSchema.safeParse(invite({ target: '가'.repeat(41) })).success).toBe(
      false,
    )
  })

  it.each([
    ['대상 없음', { target: undefined }],
    ['null 대상', { target: null }],
    ['문자열이 아닌 id', { id: 1 }],
    ['여분 키', { ordinal: 2 }],
  ])('거부한다: %s', (_name, over) => {
    expect(houseInviteCommandSchema.safeParse(invite(over)).success).toBe(false)
  })
})

describe('HOUSE_COMMAND_SCHEMAS', () => {
  it('초대 명령 하나를 묶는다', () => {
    expect(HOUSE_COMMAND_SCHEMAS).toEqual([houseInviteCommandSchema])
  })
})
