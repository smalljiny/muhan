// 가·들어가(go) 진입점 해석(exit-prefix-go-command 스펙 §3.4·D11) — interpretCommandLine이 go 핸들러로
// world:go를 만들고, 방향 이동(move) 동사는 여전히 world:move로 남는다.
import { clientCommandSchema, type ClientCommand } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { interpretCommandLine } from './interpretCommandLine.js'

describe('interpretCommandLine go', () => {
  it.each<[string, ClientCommand]>([
    ['가', { type: 'world:go' }],
    ['들어가', { type: 'world:go' }],
    ['승강기 가', { type: 'world:go', exit: '승강기' }],
    ['승강기 들어가', { type: 'world:go', exit: '승강기' }],
    ['문 2 들어가', { type: 'world:go', exit: '문', exitOrdinal: 2 }],
    ['문 2 가', { type: 'world:go', exit: '문', exitOrdinal: 2 }],
    ['ㄴ 가', { type: 'world:go', exit: 'ㄴ' }],
  ])('%j → world:go', (line, expected) => {
    expect(interpretCommandLine(line)).toStrictEqual({ kind: 'command', command: expected })
    expect(clientCommandSchema.safeParse(expected).success).toBe(true)
  })

  it.each([['문 0 가'], ['문 100 들어가'], ['문 -1 가']])('%j → 로컬 거부', (line) => {
    expect(interpretCommandLine(line)).toStrictEqual({
      kind: 'reject',
      message: '그런 출구는 없습니다.', // command6.c:103
    })
  })

  it.each<[string, ClientCommand]>([
    ['동', { type: 'world:move', direction: '동' }],
    ['나가', { type: 'world:move', direction: '밖' }],
  ])('move 동사 %j는 여전히 world:move다', (line, expected) => {
    expect(interpretCommandLine(line)).toStrictEqual({ kind: 'command', command: expected })
  })
})
