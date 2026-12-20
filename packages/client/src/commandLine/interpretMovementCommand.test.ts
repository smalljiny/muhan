// 이동 확장 명령(귀환·경계·눌러, movement-command-extensions D13·D14)의 입력란 해석.
// 마지막 단어가 동사라 `단추 2 눌러`가 계획의 "눌러 단추 2"(동사 눌러, 인자 단추·서수 2)다.
// 생성 명령은 모두 shared clientCommandSchema를 통과해야 한다.
import { clientCommandSchema, type ClientCommand } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { interpretCommandLine } from './interpretCommandLine.js'
import { interpretMovementCommand } from './interpretMovementCommand.js'
import { tokenizeCommandLine } from './tokenizeCommandLine.js'

const LONG_NAME = 'ㄱ'.repeat(40)
const TRUNCATED = 'ㄱ'.repeat(32)

describe('interpretMovementCommand', () => {
  it.each<[string, ClientCommand]>([
    // 귀환 — 인자를 받지 않는다.
    ['귀', { type: 'world:recall' }],
    ['귀환', { type: 'world:recall' }],
    ['아무거나 귀환', { type: 'world:recall' }],
    ['아무거나 3 귀', { type: 'world:recall' }],
    // 경계 — 인자를 무시한다.
    ['경계', { type: 'world:prepare' }],
    ['뭐 경계', { type: 'world:prepare' }],
    // 눌러·밀어 — 인자가 없으면 target 없이 보내 서버가 "무얼 누릅니까?"를 돌려준다.
    ['눌러', { type: 'world:push' }],
    ['밀어', { type: 'world:push' }],
    ['단추 눌러', { type: 'world:push', target: '단추' }],
    ['단추 2 눌러', { type: 'world:push', target: '단추', ordinal: 2 }],
    ['단추 99 밀어', { type: 'world:push', target: '단추', ordinal: 99 }],
    // 서수 1은 생략하고 셋째 이후 인자는 버린다.
    ['단추 1 밀어', { type: 'world:push', target: '단추' }],
    ['단추 2 돌 3 눌러', { type: 'world:push', target: '단추', ordinal: 2 }],
  ])('%j → 명령', (line, expected) => {
    expect(interpretCommandLine(line)).toStrictEqual({ kind: 'command', command: expected })
    expect(clientCommandSchema.safeParse(expected).success).toBe(true)
  })

  it('눌러 지목 이름을 와이어 상한 32자로 자른다', () => {
    const expected: ClientCommand = { type: 'world:push', target: TRUNCATED }
    expect(interpretCommandLine(`${LONG_NAME} 눌러`)).toStrictEqual({
      kind: 'command',
      command: expected,
    })
    expect(clientCommandSchema.safeParse(expected).success).toBe(true)
  })

  it.each([['단추 0 밀어'], ['단추 100 밀어'], ['단추 -1 눌러']])(
    '서수가 와이어 범위 밖인 %j는 원문으로 로컬 거부한다',
    (line) => {
      expect(interpretCommandLine(line)).toStrictEqual({
        kind: 'reject',
        message: '그같은 물건이 없습니다.',
      })
    },
  )

  it('handler를 직접 받아 토큰화 결과를 해석한다', () => {
    expect(interpretMovementCommand('return_square', tokenizeCommandLine('뭐 귀환'))).toStrictEqual(
      { kind: 'command', command: { type: 'world:recall' } },
    )
    expect(interpretMovementCommand('prepare', tokenizeCommandLine('뭐 경계'))).toStrictEqual({
      kind: 'command',
      command: { type: 'world:prepare' },
    })
    expect(interpretMovementCommand('special', tokenizeCommandLine('단추 2 눌러'))).toStrictEqual({
      kind: 'command',
      command: { type: 'world:push', target: '단추', ordinal: 2 },
    })
  })
})
