// 초대 입력란 해석 property(private-house-invite 스펙 §3.4) — 동사가 초대인 줄은 무엇이 와도
// 로컬 거부 문구이거나 clientCommandSchema를 통과하는 house:invite다(bad_payload 없음).
// 재현: `FC_SEED=<n> pnpm --filter client exec vitest run <이 파일>`.
import fc from 'fast-check'
import { clientCommandSchema } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { expectAllSeen, resolveSeed } from '../test/property.testutil.js'
import { interpretCommandLine } from './interpretCommandLine.js'
import { tokenizeCommandLine } from './tokenizeCommandLine.js'

const RANDOM_RUNS = 1000
// 초대 대상의 와이어 상한(houseInviteCommandSchema)
const NAME_MAX = 40
const BAD_NAME = '사람의 이름은 한글로 적어야 합니다.'

const word = fc.oneof(
  fc.constantFrom('가람', 'Bob', '0', '2', '-1', '100', '#', '\t', '\u200b'),
  fc.string({ unit: 'binary', maxLength: NAME_MAX + 5, size: 'max' }),
)
const head = fc.oneof(
  { weight: 4, arbitrary: fc.array(word, { maxLength: 9 }).map((words) => words.join(' ')) },
  {
    weight: 1,
    arbitrary: fc.integer({ min: NAME_MAX - 1, max: NAME_MAX + 1 }).map((n) => '😀'.repeat(n)),
  },
)

describe('interpretHouseCommand property', () => {
  it('초대 줄은 로컬 거부이거나 스키마를 통과하는 house:invite다', () => {
    const seed = resolveSeed()
    const seen = { list: 0, named: 0, badName: 0 }
    const examples: Array<[string]> = [[''], ['가람'], ['가람 나래'], ['가'.repeat(NAME_MAX + 1)]]
    fc.assert(
      fc.property(head, (text) => {
        // `!`로 시작하는 줄은 직전 명령 반복이라 동사 해석에 오지 않는다.
        fc.pre(!text.startsWith('!'))
        const line = `${text} 초대`
        const { args } = tokenizeCommandLine(line)
        const only = args.length === 1 ? (args[0]?.word ?? '') : ''
        const result = interpretCommandLine(line)
        // 상한은 코드 포인트로 센다.
        if ([...only].length > NAME_MAX) {
          expect(result).toEqual({ kind: 'reject', message: BAD_NAME })
          seen.badName += 1
          return
        }
        if (result.kind !== 'command') throw new Error(`${result.kind}가 나왔다`)
        expect(result.command).toEqual({ type: 'house:invite', target: only })
        expect(clientCommandSchema.safeParse(result.command).success).toBe(true)
        if (only === '') seen.list += 1
        else seen.named += 1
      }),
      { seed, examples, numRuns: RANDOM_RUNS + examples.length },
    )
    expectAllSeen(seen, seed)
  })
})
