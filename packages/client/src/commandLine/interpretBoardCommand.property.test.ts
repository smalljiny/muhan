// 게시판 동사 해석 property(계획 Story 8) — 임의 정수와 임의 인자로 만든 게시판 동사 줄은 bad_payload를 낼
// 명령을 만들지 않는다. 결과가 command면 늘 클라이언트 명령 스키마를 통과한다.
import fc from 'fast-check'
import { clientCommandSchema } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { interpretCommandLine } from './interpretCommandLine.js'

const BOARD_VERBS = ['게시판', '써', '읽어', '글삭제'] as const

const number = fc.oneof(
  fc.integer(),
  fc.integer({ min: -3, max: 1_000_002 }),
  fc.bigInt({ min: -(10n ** 25n), max: 10n ** 25n }),
)
const word = fc.oneof(
  fc.constant('게시판'),
  fc.stringMatching(/^[가-힣]{1,6}$/),
  fc.string({ minLength: 1, maxLength: 6 }),
)
const piece = fc.oneof(word, number.map(String))

describe('board verb lines', () => {
  it('never build a command that the client command schema rejects', () => {
    const line = fc
      .tuple(fc.array(piece, { maxLength: 4 }), fc.constantFrom(...BOARD_VERBS))
      .map(([pieces, verb]) => [...pieces, verb].join(' '))
      // `!`로 시작하는 줄은 직전 명령 반복이라 해석 전에 passthrough다.
      .filter((text) => !text.startsWith('!'))
    fc.assert(
      fc.property(line, (text) => {
        const result = interpretCommandLine(text)
        if (result.kind === 'command') {
          expect(clientCommandSchema.safeParse(result.command).success).toBe(true)
        }
      }),
      { numRuns: 2000 },
    )
  })
})
