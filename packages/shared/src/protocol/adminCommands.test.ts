import { describe, it, expect } from 'vitest'
import { CHAT_TEXT_MAX, adminRunCommandSchema, clientCommandSchema } from './index.js'

/** 관리 명령 admin:run의 스키마(essential-admin-commands 스펙 §3.1). */

const run = (over: Record<string, unknown> = {}) => ({
  type: 'admin:run',
  line: '안녕하세요 *방송',
  action: { kind: 'broadcast', text: '안녕하세요' },
  ...over,
})
const broadcast = (text: unknown, over: object = {}) =>
  run({ action: { kind: 'broadcast', text, ...over } })
const restrict = (args: unknown, over: object = {}) =>
  run({ line: '철수 *제한', action: { kind: 'restrict', args, ...over } })

describe('admin:run', () => {
  it.each([
    ['상관 키 없음', run()],
    ['상관 키 있음', run({ id: 'cmd-1' })],
    ['line 1자', run({ line: '가' })],
    ['line 상한', run({ line: '가'.repeat(CHAT_TEXT_MAX) })],
    ['빈 text(서버가 거부한다)', broadcast('')],
    ['text 상한', broadcast('가'.repeat(CHAT_TEXT_MAX))],
    ['접속자 목록', run({ line: '*누구', action: { kind: 'users' } })],
    ['제한', restrict(['철수'])],
    ['제한 해제', restrict(['철수', '해제'])],
    ['제한 — 빈 목록(서버가 거부한다)', restrict([])],
    ['제한 — 세 단어(서버가 거부한다)', restrict(['철수', '해제', '2'])],
    ['공백과 제어 문자가 든 text(서버가 정리한다)', broadcast('  점검\n합니다 ')],
  ])('%s — 스키마와 clientCommandSchema가 그대로 받는다', (_name, command) => {
    expect(adminRunCommandSchema.parse(command)).toEqual(command)
    expect(clientCommandSchema.parse(command)).toEqual(command)
  })

  it.each([
    ['빈 line', run({ line: '' })],
    ['line 상한 초과', run({ line: '가'.repeat(CHAT_TEXT_MAX + 1) })],
    ['line 누락', run({ line: undefined })],
    ['action 누락', run({ action: undefined })],
    ['모르는 action', run({ action: { kind: 'shutdown' } })],
    ['역할을 바꾸는 action', run({ action: { kind: 'role', role: 'admin' } })],
    ['kind 없는 action', run({ action: { text: '안녕하세요' } })],
    ['text 누락', broadcast(undefined)],
    ['text 상한 초과', broadcast('가'.repeat(CHAT_TEXT_MAX + 1))],
    ['명령의 남는 필드', run({ role: 'dm' })],
    ['action의 남는 필드', broadcast('안녕하세요', { name: '철수' })],
    ['접속자 목록의 남는 필드', run({ action: { kind: 'users', full: true } })],
    ['제한의 단어 목록 누락', restrict(undefined)],
    ['목록이 아닌 제한의 단어', restrict('철수')],
    ['제한의 빈 단어', restrict(['철수', ''])],
    ['문자열이 아닌 제한의 단어', restrict([1])],
    ['제한의 단어 상한 초과', restrict(['가'.repeat(CHAT_TEXT_MAX + 1)])],
    ['제한의 단어 수 상한 초과', restrict(Array(CHAT_TEXT_MAX + 1).fill('가'))],
    ['제한의 남는 필드', restrict(['철수'], { accountId: 'acc-1' })],
    ['문자열이 아닌 id', run({ id: 1 })],
  ])('거부한다: %s', (_name, command) => {
    expect(adminRunCommandSchema.safeParse(command).success).toBe(false)
    expect(clientCommandSchema.safeParse(command).success).toBe(false)
  })
})
