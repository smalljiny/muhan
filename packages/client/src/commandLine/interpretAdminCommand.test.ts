// 관리 명령의 입력줄 해석(essential-admin-commands 스펙 §3.1). 클라이언트는 역할을 모르므로 인자가 틀려도 보낸다.
import { clientCommandSchema, type AdminRunCommand } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { interpretCommandLine } from './interpretCommandLine.js'

type AdminAction = AdminRunCommand['action']

const broadcast = (text: string): AdminAction => ({ kind: 'broadcast', text })
const USERS: AdminAction = { kind: 'users' }
const restrict = (...args: string[]): AdminAction => ({ kind: 'restrict', args })

/** 친 줄이 그대로 실린 관리 명령이 되고, 그 명령이 송신 검증을 통과하는지 본다. */
function expectAdmin(line: string, action: AdminAction): void {
  const command = { type: 'admin:run', line, action }
  expect(interpretCommandLine(line)).toStrictEqual({ kind: 'command', command })
  expect(clientCommandSchema.safeParse(command).success).toBe(true)
}

describe('interpretCommandLine — 관리 명령의 동사', () => {
  it.each<[string, AdminAction]>([
    ['*방송', broadcast('')],
    ['*broad', broadcast('')],
    ['*b', broadcast('')],
    ['*누구', USERS],
    ['*users', USERS],
    ['*누', USERS],
    ['*u', USERS],
    ['*제한', restrict()],
    ['*lock', restrict()],
    ['*제', restrict()],
    ['*loc', restrict()],
  ])('%s', (line, action) => {
    expectAdmin(line, action)
  })

  it('동사의 영문은 대소문자를 가리지 않는다', () => {
    expectAdmin('Hello *BROAD', broadcast('Hello'))
  })

  it.each([
    ['*방', 'dm_rmstat'],
    ['*l', 'dm_log'],
    ['*누구든', 'dm_list'],
    ['*활성', 'list_act'],
    ['*정보', 'dm_info'],
  ])('%s(%s)은 지금처럼 원문을 보낸다', (line) => {
    expect(interpretCommandLine(line)).toStrictEqual({ kind: 'passthrough' })
  })

  it('!로 시작하는 줄은 지금처럼 원문을 보낸다', () => {
    expect(interpretCommandLine('!안녕 *방송')).toStrictEqual({ kind: 'passthrough' })
  })
})

describe('interpretCommandLine — 관리 명령의 글과 인자', () => {
  it.each<[string, AdminAction]>([
    // 글자를 바꾸거나 숫자를 서수로 떼지 않는다.
    ['안녕  여러분 2 *방송', broadcast('안녕  여러분 2')],
    ['Hello #1, World! *방송', broadcast('Hello #1, World!')],
    ['하나 둘 셋 넷 다섯 여섯 일곱 여덟 *방송', broadcast('하나 둘 셋 넷 다섯 여섯 일곱 여덟')],
    ['Kim 해제 *제한', restrict('Kim', '해제')],
    ['쥐 2 *제한', restrict('쥐', '2')],
    ['Kim   해제 *제한', restrict('Kim', '해제')],
    // 인자가 많아도 로컬에서 거부하지 않는다.
    ['가 나 다 라 마 바 사 아 *제한', restrict('가', '나', '다', '라', '마', '바', '사', '아')],
    ['철수 *누구', USERS],
  ])('%s', (line, action) => {
    expectAdmin(line, action)
  })

  it('line에는 앞 공백까지 친 그대로 남는다', () => {
    expectAdmin('  안녕  *방송', broadcast('안녕'))
    expectAdmin('   *제한', restrict())
  })
})

describe('interpretCommandLine — 관리 명령으로 끝나지 않는 말하기 줄', () => {
  it.each([
    ['*방송.', '*방송.'],
    ['*방송!', '*방송!'],
    ['*방송?', '*방송?'],
    ['*방송 ', '*방송'],
    ['안녕 *방송 ', '안녕 *방송'],
    ['철수 *제한.', '철수 *제한.'],
    ['*누구 ', '*누구'],
  ])('%j는 방 말하기다', (line, text) => {
    expect(interpretCommandLine(line)).toStrictEqual({
      kind: 'command',
      command: { type: 'chat:message', channel: 'say', text },
    })
  })
})
