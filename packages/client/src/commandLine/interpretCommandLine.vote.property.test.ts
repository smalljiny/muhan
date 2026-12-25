// 입력란 투표 property(vote-booth-ballot 스펙 §3.7) — 원본 vote(command11.c:184-249)는 cmnd 인자를 읽지
// 않으므로, 어떤 인자를 앞에 두어도 줄은 passthrough·로컬 거부가 아닌 vote:open 명령이 되고 클라이언트 명령
// 스키마를 통과한다. 재현: `FC_SEED=<n> pnpm --filter client exec vitest run <이 파일>`
// (docs/specs/property-testing.md "CI 비-vacuity 카운터").
import fc from 'fast-check'
import { clientCommandSchema } from 'shared/protocol'
import { describe, expect, it } from 'vitest'
import { expectAllSeen, resolveSeed } from '../test/property.testutil.js'
import { interpretCommandLine } from './interpretCommandLine.js'

const RANDOM_RUNS = 1000

// `!`로 시작하는 줄은 직전 명령 반복 passthrough라 뺀다.
const headArb = fc
  .oneof(
    fc.string({ maxLength: 40 }),
    fc.string({ unit: 'grapheme', maxLength: 20 }),
    fc
      .array(fc.constantFrom('철수', '1', '-', '#', ' ', 'a', 'Z'), { maxLength: 12 })
      .map((parts) => parts.join(' ')),
  )
  .filter((head) => !head.startsWith('!'))

describe('interpretCommandLine vote property', () => {
  it('동사가 투표인 임의 줄은 늘 스키마를 통과하는 vote:open이다', () => {
    const seed = resolveSeed()
    const seen = { bare: 0, oneArg: 0, manyArgs: 0 }
    const examples: Array<[string]> = [[''], ['아무거나'], ['a b 3 c']]
    fc.assert(
      fc.property(headArb, (head) => {
        const result = interpretCommandLine(head === '' ? '투표' : `${head} 투표`)
        expect(result).toStrictEqual({ kind: 'command', command: { type: 'vote:open' } })
        if (result.kind !== 'command') return
        expect(clientCommandSchema.safeParse(result.command).success).toBe(true)
        const words = head.split(' ').filter((word) => word !== '').length
        if (words === 0) seen.bare += 1
        else if (words === 1) seen.oneArg += 1
        else seen.manyArgs += 1
      }),
      { seed, examples, numRuns: RANDOM_RUNS + examples.length },
    )
    expectAllSeen(seen, seed)
  })
})
