// 엿봐·훔쳐 입력란 해석 property(peek-steal-skills 스펙 §3.6) — `… 엿봐`·`… 훔쳐` 줄은 인자가 무엇이든
// 로컬 거부이거나 clientCommandSchema를 통과하는 world:peek·world:steal 명령이다(bad_payload 없음).
import fc from 'fast-check'
import { clientCommandSchema } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { interpretCommandLine } from './interpretCommandLine.js'
import { PEEK_STEAL_LOCAL_REJECT } from './interpretPeekStealCommand.js'

const EXPECTED_TYPE = { 엿봐: 'world:peek', 훔쳐: 'world:steal' } as const
type Verb = keyof typeof EXPECTED_TYPE

const REJECT_MESSAGES: ReadonlySet<string> = new Set(Object.values(PEEK_STEAL_LOCAL_REJECT))

// 인자 조각 — 한글 이름·긴 이름·임의 유니코드·서수 숫자(범위 밖 포함)·공백을 섞는다.
const piece = fc.oneof(
  fc.constantFrom('주정뱅이', '소주', '모두', '모든소주', '철수'),
  fc.string({
    unit: fc.constantFrom('가', '나', '다', 'a'),
    minLength: 1,
    maxLength: 40,
    size: 'max',
  }),
  fc.fullUnicodeString({ minLength: 1, maxLength: 8 }),
  fc.integer({ min: -200, max: 200 }).map(String),
  fc.constantFrom('0', '-', '99999999999999999999', '  '),
)

const peekStealLine = fc
  .tuple(fc.array(piece, { minLength: 0, maxLength: 6 }), fc.constantFrom<Verb>('엿봐', '훔쳐'))
  .map(([args, verb]) => ({ verb, line: [...args, verb].join(' ') }))
  // `!`로 시작하는 줄은 직전 명령 반복이라 해석 전에 passthrough다(진입점 규칙, 이 property 범위 밖).
  .filter(({ line }) => !line.startsWith('!'))

describe('interpretPeekStealCommand property', () => {
  it('엿봐·훔쳐 줄은 원본 거부이거나 스키마를 통과하는 해당 명령이다', () => {
    fc.assert(
      fc.property(peekStealLine, ({ verb, line }) => {
        const result = interpretCommandLine(line)
        if (result.kind === 'reject') {
          expect(REJECT_MESSAGES.has(result.message)).toBe(true)
          return
        }
        expect(result.kind).toBe('command')
        if (result.kind !== 'command') return
        expect(result.command.type).toBe(EXPECTED_TYPE[verb])
        expect(clientCommandSchema.safeParse(result.command).success).toBe(true)
      }),
      { numRuns: 500 },
    )
  })
})
