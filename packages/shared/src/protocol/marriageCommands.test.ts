import { describe, it, expect } from 'vitest'
import {
  MARRIAGE_COMMAND_SCHEMAS,
  marriageDivorceCommandSchema,
  marriageMarryCommandSchema,
  marriageSayCommandSchema,
} from './marriageCommands.js'
import { CHARACTER_NAME_MAX, CHAT_TEXT_MAX } from './payloads.js'

/** 결혼·이혼·사랑말 명령 스키마(marriage-commands 스펙 §3.5). */

describe('marriage:marry', () => {
  const marry = (over: object = {}) => ({ type: 'marriage:marry', target: '가람', ...over })
  const accepts = (over?: object) => marriageMarryCommandSchema.safeParse(marry(over)).success

  it.each([
    ['대상 이름', {}],
    ['빈 대상 — 서버가 M1~M5 순서로 판정한다', { target: '' }],
    ['상한 길이 대상', { target: '가'.repeat(CHARACTER_NAME_MAX) }],
    ['상관 키', { id: 'm1' }],
  ])('%s을(를) 받는다', (_name, over) => {
    expect(marriageMarryCommandSchema.parse(marry(over))).toEqual(marry(over))
  })

  it.each([
    ['상한 + 1 대상', { target: '가'.repeat(CHARACTER_NAME_MAX + 1) }],
    ['대상 없음', { target: undefined }],
    ['null 대상', { target: null }],
    ['문자열이 아닌 id', { id: 1 }],
    ['여분 키', { ordinal: 2 }],
  ])('%s을(를) 거부한다', (_name, over) => {
    expect(accepts(over)).toBe(false)
  })
})

describe('marriage:divorce', () => {
  it.each([{ type: 'marriage:divorce' }, { type: 'marriage:divorce', id: 'd1' }])(
    '%o을(를) 받는다',
    (command) => {
      expect(marriageDivorceCommandSchema.parse(command)).toEqual(command)
    },
  )

  it('여분 키를 거부한다', () => {
    const command = { type: 'marriage:divorce', target: '가람' }
    expect(marriageDivorceCommandSchema.safeParse(command).success).toBe(false)
  })
})

describe('marriage:say', () => {
  const say = (over: object = {}) => ({ type: 'marriage:say', text: '사랑해', ...over })

  it.each([
    ['본문', {}],
    ['빈 본문 — S1·S2가 S3보다 먼저다', { text: '' }],
    ['상한 길이 본문', { text: 'a'.repeat(CHAT_TEXT_MAX) }],
    ['상관 키', { id: 's1' }],
  ])('%s을(를) 받는다', (_name, over) => {
    expect(marriageSayCommandSchema.parse(say(over))).toEqual(say(over))
  })

  it.each([
    ['상한 + 1 본문', { text: 'a'.repeat(CHAT_TEXT_MAX + 1) }],
    ['본문 없음', { text: undefined }],
    ['여분 키', { target: '가람' }],
  ])('%s을(를) 거부한다', (_name, over) => {
    expect(marriageSayCommandSchema.safeParse(say(over)).success).toBe(false)
  })
})

describe('MARRIAGE_COMMAND_SCHEMAS', () => {
  it('세 스키마를 결혼·이혼·사랑말 순서로 묶는다', () => {
    expect(MARRIAGE_COMMAND_SCHEMAS).toEqual([
      marriageMarryCommandSchema,
      marriageDivorceCommandSchema,
      marriageSayCommandSchema,
    ])
  })
})
