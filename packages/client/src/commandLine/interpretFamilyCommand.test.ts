// 패거리 일곱 동사의 입력란 해석 표(family-guild-membership 스펙 §3.7). 원본은 command11.c·command12.c의
// family·boss_family·out_family·fm_out·family_who·family_member·list_family다.
import { type ClientCommand } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { interpretCommandLine } from './interpretCommandLine.js'

const NAME_40 = '가'.repeat(40)
const NAME_41 = '가'.repeat(41)

const COMMAND_ROWS: readonly [line: string, command: ClientCommand][] = [
  ['패거리가입', { type: 'family:joinOpen' }],
  ['낭인 패거리가입', { type: 'family:joinOpen' }],
  ['낭인 철수 패거리가입', { type: 'family:joinOpen' }],

  // 대상이 없어도 보낸다 — 서버가 두목 판정(A1)을 대상 없음(A2)보다 먼저 한다.
  ['가입허가', { type: 'family:approve', target: '' }],
  ['철수 가입허가', { type: 'family:approve', target: '철수' }],
  ['철수 영희 가입허가', { type: 'family:approve', target: '철수' }],
  [`${NAME_40} 가입허가`, { type: 'family:approve', target: NAME_40 }],

  ['패거리탈퇴', { type: 'family:leaveOpen' }],
  ['낭인 패거리탈퇴', { type: 'family:leaveOpen' }],
  ['낭인 철수 패거리탈퇴', { type: 'family:leaveOpen' }],

  ['패거리추방', { type: 'family:expel', target: '' }],
  ['철수 패거리추방', { type: 'family:expel', target: '철수' }],
  ['철수 영희 패거리추방', { type: 'family:expel', target: '철수' }],
  [`${NAME_40} 패거리추방`, { type: 'family:expel', target: NAME_40 }],

  // 인자가 정확히 하나일 때만 그 사람을 본다(command11.c:793).
  ['패거리누구', { type: 'family:who' }],
  ['철수 패거리누구', { type: 'family:who', target: '철수' }],
  ['철수 영희 패거리누구', { type: 'family:who' }],
  [`${NAME_41} 영희 패거리누구`, { type: 'family:who' }],
  [`${NAME_40} 패거리누구`, { type: 'family:who', target: NAME_40 }],

  ['패거리원', { type: 'family:members' }],
  ['철수 패거리원', { type: 'family:members' }],
  ['철수 영희 패거리원', { type: 'family:members' }],

  ['모든패거리', { type: 'family:list' }],
  ['낭인 모든패거리', { type: 'family:list' }],
  ['낭인 철수 모든패거리', { type: 'family:list' }],

  // 원본은 str[1]만 읽어 서수를 버린다.
  ['철수 2 가입허가', { type: 'family:approve', target: '철수' }],
  ['철수 0 패거리추방', { type: 'family:expel', target: '철수' }],
  ['철수 100 패거리누구', { type: 'family:who', target: '철수' }],
]

describe('패거리 동사 해석', () => {
  it.each(COMMAND_ROWS)('%s → 와이어 명령', (line, command) => {
    expect(interpretCommandLine(line)).toEqual({ kind: 'command', command })
  })

  // 와이어 이름 상한을 넘는 사람은 있을 수 없으므로 서버의 대상 없음 문구로 끝낸다.
  it.each([
    ['가입허가', '현재 이용중이 아닙니다.'],
    ['패거리추방', '그런 사용자는 없습니다.'],
    ['패거리누구', '현재 이용중이 아닙니다.'],
  ])('41자 대상 %s → 로컬 거부', (verb, message) => {
    expect(interpretCommandLine(`${NAME_41} ${verb}`)).toEqual({ kind: 'reject', message })
  })

  // 표의 첫 접두 일치를 따른다. `가`·`모` 한 글자는 다른 동사가 먼저다.
  it.each<[prefix: string, command: ClientCommand]>([
    ['패', { type: 'family:who' }],
    ['패거', { type: 'family:who' }],
    ['패거리', { type: 'family:who' }],
    ['가입', { type: 'family:approve', target: '' }],
    ['가입허', { type: 'family:approve', target: '' }],
    ['모든', { type: 'family:list' }],
    ['모든패', { type: 'family:list' }],
  ])('접두 %s', (prefix, command) => {
    expect(interpretCommandLine(prefix)).toEqual({ kind: 'command', command })
  })
})
