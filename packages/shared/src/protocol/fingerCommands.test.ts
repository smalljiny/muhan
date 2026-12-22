import { describe, it, expect } from 'vitest'
import { FINGER_TEXT, clientCommandSchema, fingerLookupCommandSchema } from './index.js'

/**
 * 사용자정보 명령 스키마·문구(user-finger-lookup 스펙 §3.6). 원문 문구는 원본
 * `command11.c:394-467`(iconv -f euc-kr)과 대조하고, 기대값은 리터럴로 적는다.
 */

const lookup = (over: Record<string, unknown> = {}) => ({
  type: 'finger:lookup',
  name: '철수',
  ...over,
})
const parses = (command: unknown) => fingerLookupCommandSchema.safeParse(command).success

describe('FINGER_TEXT(command11.c)', () => {
  it('스펙 §3.6 문구 표와 키·문구가 모두 같다', () => {
    expect(FINGER_TEXT).toEqual({
      needName: '누구의 정보를 보고 싶으세요?',
      noSuchUser: '그런 사용자는 없습니다.',
      forbidden: '당신은 그 사용자의 정보를 볼 수 없습니다.',
      lastSeenPrefix: '마지막 접속시간:',
      online: '현재 접속 중 입니다.',
      noMail: '받은 편지가 없습니다.',
      newMailPrefix: '새 편지가 도착한 날짜:',
      lastSeenUnknown: '기록 없음',
      busy: '사용자 정보를 찾고 있습니다. 잠시 후 다시 하세요.',
      internal: '사용자 정보를 처리할 수 없습니다',
    })
  })
})

describe('finger:lookup', () => {
  it.each([
    ['상관 키 없음', lookup()],
    ['상관 키 있음', lookup({ id: 'cmd-1' })],
  ])('%s — 스키마와 clientCommandSchema가 그대로 받는다', (_name, command) => {
    expect(fingerLookupCommandSchema.parse(command)).toEqual(command)
    expect(clientCommandSchema.parse(command)).toEqual(command)
  })

  it.each([
    ['빈 이름(서버가 F1로 거부)', 0, true],
    ['한 글자', 1, true],
    ['상한', 40, true],
    ['상한 초과', 41, false],
  ])('name %s(%i자) → %s', (_name, length, expected) => {
    expect(parses(lookup({ name: '가'.repeat(length) }))).toBe(expected)
  })

  it.each([
    ['줄바꿈', '\n'],
    ['RLO', '\u202e'],
    ['ZWJ', '\u200d'],
  ])('name의 이름 금지 문자(%s)를 거부한다', (_name, char) => {
    expect(parses(lookup({ name: `철${char}수` }))).toBe(false)
  })

  it.each([
    ['모르는 키', { target: '철수' }],
    ['name 누락', { name: undefined }],
    ['name null', { name: null }],
    ['문자열이 아닌 name', { name: 1 }],
    ['문자열이 아닌 id', { id: 1 }],
  ])('%s을(를) 거부한다', (_name, over) => {
    expect(parses(lookup(over))).toBe(false)
    expect(clientCommandSchema.safeParse(lookup(over)).success).toBe(false)
  })
})
