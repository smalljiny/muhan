// 건강·점수·정보 입력란 해석 property(status-health-info-commands 스펙 §3.5·§3.8) — 임의 인자 조각 뒤에
// 건강·점수·정보를 둔 줄은 늘 고정 프레임 명령이고 clientCommandSchema를 통과한다(bad_payload 없음).
import fc from 'fast-check'
import { clientCommandSchema } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { interpretCommandLine } from './interpretCommandLine.js'

const VERB_ACTION = { 건강: 'health', 점수: 'health', 정보: 'info' } as const
type SheetVerb = keyof typeof VERB_ACTION

const WORD_PARTS = ['사과', '3', '0', '-1', '100', '아무거나', '#', '😀', 'ㄱ'.repeat(600)]

// 공백 없고 `!`로 시작하지 않는 조각 — `!` 줄은 반복 passthrough다.
const argWord: fc.Arbitrary<string> = fc.oneof(
  fc.constantFrom(...WORD_PARTS),
  fc
    .string({ minLength: 1, maxLength: 40 })
    .filter((word) => !/\s/.test(word) && !word.startsWith('!')),
  fc.integer().map(String),
)

const sheetLine: fc.Arbitrary<[string, SheetVerb]> = fc
  .tuple(fc.array(argWord, { maxLength: 3 }), fc.constantFrom<SheetVerb>('건강', '점수', '정보'))
  .map(([parts, verb]) => [[...parts, verb].join(' '), verb])

describe('interpretCommandLine sheet properties', () => {
  it('건강·점수·정보로 끝나는 줄은 늘 스키마를 통과하는 고정 프레임이다', () => {
    fc.assert(
      fc.property(sheetLine, ([line, verb]) => {
        const result = interpretCommandLine(line)
        expect(result.kind).toBe('command')
        if (result.kind !== 'command') return
        expect(clientCommandSchema.safeParse(result.command).success).toBe(true)
        expect(result.command).toStrictEqual({ type: 'info:query', action: VERB_ACTION[verb] })
      }),
      { numRuns: 2000 },
    )
  })
})
