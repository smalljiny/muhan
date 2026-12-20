// 입력란 경유 자기 강화 기술 해석(class-self-buff-skills G6·D16). 마지막 단어가 동사(SOV)이고,
// 다섯 동사는 인자를 받지 않아 동사 앞 단어는 버린다.
import type { ClientCommand } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { interpretCommandLine } from './interpretCommandLine.js'

describe('interpretCommandLine (skill:selfBuff)', () => {
  it.each<[string, ClientCommand]>([
    ['활보법', { type: 'skill:selfBuff', skill: 'haste' }],
    ['아무개 활보법', { type: 'skill:selfBuff', skill: 'haste' }],
    ['빨리 참선', { type: 'skill:selfBuff', skill: 'meditate' }],
    ['참선', { type: 'skill:selfBuff', skill: 'meditate' }],
    ['신원법', { type: 'skill:selfBuff', skill: 'pray' }],
    ['기공집결', { type: 'skill:selfBuff', skill: 'power' }],
    ['살기충전', { type: 'skill:selfBuff', skill: 'accurate' }],
  ])('%j → 명령', (line, expected) => {
    expect(interpretCommandLine(line)).toStrictEqual({ kind: 'command', command: expected })
  })
})
