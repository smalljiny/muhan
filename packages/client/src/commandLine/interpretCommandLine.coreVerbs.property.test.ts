// 입력란 핵심 동사 해석 property(command-line-core-verbs) — 핵심 동사를 마지막 단어로 둔 임의 문장에서
// 던지지 않고, 만든 명령은 늘 클라이언트 명령 스키마를 통과한다. 이동(move) 문장은 로컬 거부 없이
// direction 1~32자의 world:move가 된다.
import fc from 'fast-check'
import { clientCommandSchema } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { interpretCommandLine } from './interpretCommandLine.js'
import { ORACLE_VERB_TABLE } from './oracleVerbTable.js'

// ORACLE_VERB_TABLE move 항목의 고유 입력 43개(global.c:204-248) — 표에서 뽑아 표가 바뀌면 따라간다.
const MOVE_VERBS = [
  ...new Set(
    ORACLE_VERB_TABLE.filter((entry) => entry.handler === 'move').map((entry) => entry.verb),
  ),
]

const WORD_PARTS = ['철수', '사과', 'abc', 'A', '0', '1', '2', '99', '100', '-1', '#', '-', '😀']

// 한글·ASCII·숫자·#·-·긴 문자열·이모지 단어 0~6개 뒤에 동사를 둔 문장.
function sentenceOf(verbs: readonly string[]): fc.Arbitrary<string> {
  return fc
    .tuple(
      fc.array(
        fc.oneof(
          fc.constantFrom(...WORD_PARTS),
          // `!`로 시작하는 줄은 반복 passthrough라 첫 단어가 `!`로 시작하지 않게 한다.
          fc.string({ maxLength: 20 }).filter((word) => !word.startsWith('!')),
          fc.integer().map(String),
          fc.constant('가'.repeat(600)),
        ),
        { maxLength: 6 },
      ),
      fc.constantFrom(...verbs),
    )
    .map(([parts, verb]) => (parts.length === 0 ? verb : `${parts.join(' ')} ${verb}`))
}

describe('interpretCommandLine core verb properties', () => {
  it('move 문장은 던지지 않고 스키마를 통과하는 world:move가 되며 로컬 거부가 없다', () => {
    fc.assert(
      fc.property(sentenceOf(MOVE_VERBS), (line) => {
        const result = interpretCommandLine(line)
        expect(result.kind).toBe('command')
        if (result.kind !== 'command') return
        expect(clientCommandSchema.safeParse(result.command).success).toBe(true)
        expect(result.command.type).toBe('world:move')
        if (result.command.type !== 'world:move') return
        expect(result.command.direction.length).toBeGreaterThanOrEqual(1)
        expect(result.command.direction.length).toBeLessThanOrEqual(32)
      }),
      { numRuns: 2000 },
    )
  })
})
