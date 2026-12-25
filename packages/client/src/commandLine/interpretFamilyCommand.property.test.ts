// 패거리 입력란 해석 property(family-guild-membership 스펙 §3.11) — 동사가 여덟 중 하나인 줄은 무엇이 와도
// passthrough가 아니고, 로컬 거부 문구이거나 clientCommandSchema를 통과하는 그 동사의 명령이다.
import fc from 'fast-check'
import { clientCommandSchema } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { interpretCommandLine } from './interpretCommandLine.js'
import { FAMILY_LOCAL_REJECT } from './interpretFamilyCommand.js'

const NUM_RUNS = 1000
const REJECT_MESSAGES: ReadonlySet<string> = new Set(Object.values(FAMILY_LOCAL_REJECT))

const VERB_COMMAND_TYPES: Readonly<Record<string, string>> = {
  패거리가입: 'family:joinOpen',
  가입허가: 'family:approve',
  패거리탈퇴: 'family:leaveOpen',
  패거리추방: 'family:expel',
  패거리누구: 'family:who',
  패거리원: 'family:members',
  모든패거리: 'family:list',
  선전포고: 'family:war',
}

const word = fc.oneof(
  fc.constantFrom('철수', 'Bob', '모두', '0', '1', '100', '-1', '#', '\t', '\u200b'),
  fc.string({ unit: 'binary', maxLength: 50, size: 'max' }),
)
const head = fc.oneof(
  { weight: 3, arbitrary: fc.array(word, { maxLength: 9 }).map((words) => words.join(' ')) },
  // 이름 상한(40자) 앞뒤 — 아래 갈래 확인이 우연에 기대지 않게 한다.
  {
    weight: 1,
    arbitrary: fc.integer({ min: 39, max: 41 }).map((n) => '가'.repeat(n)),
  },
)

// `!`로 시작하는 줄은 직전 명령 반복이라 동사 해석에 오지 않는다.
const familyLine = fc
  .tuple(head, fc.constantFrom(...Object.keys(VERB_COMMAND_TYPES)))
  .map(([text, verb]) => ({ line: `${text} ${verb}`, verb }))
  .filter(({ line }) => !line.startsWith('!'))

describe('interpretFamilyCommand property', () => {
  it('패거리 줄은 로컬 거부이거나 스키마를 통과하는 그 동사의 명령이다', () => {
    const seen = new Set<string>()
    fc.assert(
      fc.property(familyLine, ({ line, verb }) => {
        const result = interpretCommandLine(line)
        if (result.kind === 'passthrough') throw new Error('passthrough가 나왔다')
        if (result.kind === 'reject') {
          expect(REJECT_MESSAGES.has(result.message)).toBe(true)
          seen.add(result.message)
          return
        }
        expect(result.command.type).toBe(VERB_COMMAND_TYPES[verb])
        expect(clientCommandSchema.safeParse(result.command).success).toBe(true)
        seen.add(result.command.type)
      }),
      { numRuns: NUM_RUNS },
    )
    // 생성기가 명령 여덟 종류와 거부 문구를 모두 지나는지 확인한다.
    expect(seen).toEqual(new Set([...Object.values(VERB_COMMAND_TYPES), ...REJECT_MESSAGES]))
  })
})
