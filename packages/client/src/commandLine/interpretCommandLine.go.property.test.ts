// 가·들어가(go) 입력란 해석 property(exit-prefix-go-command 스펙 §3.4·G3) — 임의 인자 조각 뒤에 가·들어가를
// 둔 줄은 던지지 않고, 로컬 거부("그런 출구는 없습니다.")이거나 clientCommandSchema를 통과하는 world:go다.
// 서버에 bad_payload를 일으킬 프레임을 만들지 않는다는 뜻이다.
import fc from 'fast-check'
import { clientCommandSchema } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { interpretCommandLine } from './interpretCommandLine.js'

const GO_REJECT = '그런 출구는 없습니다.' // command6.c:103
const WORD_PARTS = ['문', '승강기', '입구', 'ㄴ', '0', '1', '2', '99', '100', '-1', '-', '#', '😀']

// 한글·숫자·음수·긴 단어·공백 조각 0~6개 뒤에 가·들어가를 둔 줄.
const goLine: fc.Arbitrary<string> = fc
  .tuple(
    fc.array(
      fc.oneof(
        fc.constantFrom(...WORD_PARTS),
        // `!`로 시작하는 줄은 반복 passthrough라 첫 조각이 `!`로 시작하지 않게 한다.
        fc.string({ maxLength: 40 }).filter((word) => !word.startsWith('!')),
        fc.integer().map(String),
        fc.constant('ㄱ'.repeat(600)),
        fc.constant('  '),
      ),
      { maxLength: 6 },
    ),
    fc.constantFrom('가', '들어가'),
  )
  .map(([parts, verb]) => (parts.length === 0 ? verb : `${parts.join(' ')} ${verb}`))

describe('interpretCommandLine go properties', () => {
  it('가·들어가 줄은 던지지 않고 로컬 거부이거나 스키마를 통과하는 world:go다', () => {
    fc.assert(
      fc.property(goLine, (line) => {
        const result = interpretCommandLine(line)
        if (result.kind === 'reject') {
          expect(result.message).toBe(GO_REJECT)
          return
        }
        // 줄이 동사로 끝나고 `!`로 시작하지 않으므로 passthrough가 되지 않는다.
        expect(result.kind).toBe('command')
        if (result.kind !== 'command') return
        expect(result.command.type).toBe('world:go')
        expect(clientCommandSchema.safeParse(result.command).success).toBe(true)
      }),
      { numRuns: 2000 },
    )
  })
})
