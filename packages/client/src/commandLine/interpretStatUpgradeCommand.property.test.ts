// 입력란 향상 property(stat-upgrade-purchase 스펙 §3.10, D14) — 직업 판정(U1)이 인자 판정(U2)보다 먼저라
// 로컬 거부를 두지 않는다. 동사가 `향상`인 줄은 앞에 무엇이 오든 스키마를 통과하는
// progress:statUpgrade가 된다(passthrough·bad_payload가 생기지 않는다).
import fc from 'fast-check'
import { clientCommandSchema, STAT_UPGRADE_WORDS } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { interpretCommandLine } from './interpretCommandLine.js'

// 올릴 대상 단어, 토크나이저 특수 문자, 이름 금지 문자(제로 폭·방향 제어·제어문자).
const PIECES = ['체력', '도력', '힘', '사과', 'ABC', '12', '-', '#', ' ', '  ', '\t', '\n', '\0']
const FORBIDDEN = ['\u200b', '\u200d', '\u202e', '\u2066', '\ufeff', '\u3164', '\ud800']

const headText: fc.Arbitrary<string> = fc
  .array(
    fc.oneof(
      fc.constantFrom(...PIECES, ...FORBIDDEN),
      fc.string({ unit: 'binary', maxLength: 12 }),
      fc.string({ unit: 'grapheme', maxLength: 12 }),
    ),
    { maxLength: 12 },
  )
  .map((parts) => parts.join(''))
  // `!`로 시작하는 줄은 반복 입력이라 해석 전에 passthrough가 된다.
  .filter((head) => !head.startsWith('!'))

// 아는 단어로 풀리는 줄도 충분히 나오게 첫 인자를 고정한 갈래를 둔다.
const statUpgradeLine = fc.oneof(
  { weight: 1, arbitrary: fc.constant('향상') },
  { weight: 5, arbitrary: headText.map((head) => `${head} 향상`) },
  {
    weight: 4,
    arbitrary: fc
      .tuple(fc.constantFrom(...STAT_UPGRADE_WORDS.keys()), headText)
      .map(([word, rest]) => `${word} ${rest} 향상`),
  },
)

describe('interpretCommandLine buy_states property', () => {
  it('동사가 향상인 임의 줄은 늘 스키마를 통과하는 progress:statUpgrade다', () => {
    fc.assert(
      fc.property(statUpgradeLine, (line) => {
        const result = interpretCommandLine(line)
        expect(result.kind).toBe('command')
        if (result.kind !== 'command') return
        expect(result.command.type).toBe('progress:statUpgrade')
        expect(clientCommandSchema.safeParse(result.command).success).toBe(true)
      }),
      { numRuns: 1000 },
    )
  })
})
