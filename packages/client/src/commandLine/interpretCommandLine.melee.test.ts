// 입력란 경유 직업 전투 기술 해석(melee-attack-skills G2·D12). 마지막 단어가 동사(SOV)이고, 네 동사는
// passthrough가 아니라 skill:melee 명령 또는 원문 로컬 거부로 풀린다.
import type { ClientCommand } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { interpretCommandLine } from './interpretCommandLine.js'

describe('interpretCommandLine (skill:melee)', () => {
  it.each<[string, ClientCommand]>([
    ['고블린 기습', { type: 'skill:melee', skill: 'backstab', target: '고블린' }],
    ['고블린 교란', { type: 'skill:melee', skill: 'circle', target: '고블린' }],
    ['고블린 2 맹공', { type: 'skill:melee', skill: 'bash', target: '고블린', ordinal: 2 }],
    ['철수 차기', { type: 'skill:melee', skill: 'kick', target: '철수' }],
  ])('%j → 명령', (line, expected) => {
    expect(interpretCommandLine(line)).toStrictEqual({ kind: 'command', command: expected })
  })

  it.each<[string, string]>([
    ['기습', '누구를 기습하시려구요?'],
    ['교란', '누구를 교란시키려구요?'],
    ['맹공', '누굴 때립니까?'],
    ['차기', '누굴 공격합니까?'],
  ])('인자 없는 %j는 원문으로 로컬 거부한다', (line, message) => {
    expect(interpretCommandLine(line)).toStrictEqual({ kind: 'reject', message })
  })
})
