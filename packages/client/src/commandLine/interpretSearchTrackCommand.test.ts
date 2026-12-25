// 검색·찾아·추적 입력란 해석(search-track-skills 스펙 §3.8) — 원본 search·track은 cmnd 인자를 읽지 않으므로
// 인자를 붙여도 같은 인자 없는 명령이 된다. 직업·실명·대기는 서버가 판정해 로컬 거부가 없다.
import { clientCommandSchema, type ClientCommand } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { interpretCommandLine } from './interpretCommandLine.js'
import { interpretSearchTrackCommand } from './interpretSearchTrackCommand.js'
import { tokenizeCommandLine } from './tokenizeCommandLine.js'

const SEARCH: ClientCommand = { type: 'world:search' }
const TRACK: ClientCommand = { type: 'world:track' }

describe('interpretSearchTrackCommand', () => {
  it.each<[string, ClientCommand]>([
    // command5.c:549
    ['검색', SEARCH],
    // command5.c:549
    ['찾아', SEARCH],
    // command4.c:881
    ['추적', TRACK],
    // command5.c:549 — 인자는 버린다
    ['철수 검색', SEARCH],
    // command5.c:549
    ['사과 2 찾아', SEARCH],
    // command4.c:881 — 인자는 버린다
    ['북 추적', TRACK],
    // command4.c:881
    ['철수 영희 추적', TRACK],
  ])('%j 줄을 %j 명령으로 해석한다', (line, expected) => {
    const result = interpretCommandLine(line)
    expect(result).toEqual({ kind: 'command', command: expected })
    if (result.kind === 'command') {
      expect(clientCommandSchema.safeParse(result.command).success).toBe(true)
    }
  })

  it.each<['search' | 'track', string, ClientCommand]>([
    // command5.c:549
    ['search', '검색', SEARCH],
    // command4.c:881
    ['track', '추적', TRACK],
  ])('%s 핸들러를 직접 불러도 같은 명령이다', (handler, line, expected) => {
    expect(interpretSearchTrackCommand(handler, tokenizeCommandLine(line))).toEqual({
      kind: 'command',
      command: expected,
    })
  })
})
