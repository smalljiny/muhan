// 입력란 경유 대기 공유 직업 기술 해석(turn-cooldown-skills G2·D12). 마지막 단어가 동사(SOV)이고, 네 동사는
// passthrough가 아니라 skill:turnCooldown 명령 또는 원문 로컬 거부로 풀린다.
import type { ClientCommand } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { interpretCommandLine } from './interpretCommandLine.js'

describe('interpretCommandLine (skill:turnCooldown)', () => {
  it.each<[string, ClientCommand]>([
    ['해골 방혼술', { type: 'skill:turnCooldown', skill: 'turn', target: '해골' }],
    [
      '해골 2 흡성대법',
      { type: 'skill:turnCooldown', skill: 'absorb', target: '해골', ordinal: 2 },
    ],
    ['고블린 혈도봉쇄', { type: 'skill:turnCooldown', skill: 'magic_stop', target: '고블린' }],
    ['고블린 독살포', { type: 'skill:turnCooldown', skill: 'poison_mon', target: '고블린' }],
  ])('%j → 명령', (line, expected) => {
    expect(interpretCommandLine(line)).toStrictEqual({ kind: 'command', command: expected })
  })

  it.each<[string, string]>([
    // command7.c:1215
    ['혈도봉쇄', '누구의 혈도를 봉쇄하실려구요?'],
    // command7.c:1320
    ['독살포', '누구를 중독시키시려고요?'],
    // magic3.c:169
    ['방혼술', '누구에게 주문을 거실려고요?'],
    // magic3.c:297
    ['흡성대법', '누구에게 주문을 거실려고요?'],
  ])('인자 없는 %j는 원문으로 로컬 거부한다', (line, message) => {
    expect(interpretCommandLine(line)).toStrictEqual({ kind: 'reject', message })
  })

  it('회귀: 근접 기술·자기 강화 기술 해석은 그대로다', () => {
    expect(interpretCommandLine('고블린 기습')).toStrictEqual({
      kind: 'command',
      command: { type: 'skill:melee', skill: 'backstab', target: '고블린' },
    })
    expect(interpretCommandLine('참선')).toStrictEqual({
      kind: 'command',
      command: { type: 'skill:selfBuff', skill: 'meditate' },
    })
  })
})
