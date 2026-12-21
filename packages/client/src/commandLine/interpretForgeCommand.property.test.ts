// 제련·무기만들기 입력란 해석 property(smithy-forge-commands 스펙 §3.4) — 임의 인자 + 동사 줄은 늘
// forge:open{variant}이 되고 clientCommandSchema를 통과한다(인자를 읽지 않으므로 거부·passthrough가 없다).
import fc from 'fast-check'
import { clientCommandSchema } from 'shared/protocol'
import { describe, expect, it } from 'vitest'
import { interpretCommandLine } from './interpretCommandLine.js'

const VERBS = [
  ['제련', 'forge'],
  ['무기만들기', 'newforge'],
] as const

// 인자 한 개 — 공백이 없는 임의 유니코드 단어와 숫자(서수 자리)를 섞는다. 공백은 단어 구분자다.
const argWord = fc.oneof(
  fc.fullUnicodeString({ minLength: 1, maxLength: 8 }).filter((word) => !/\s/.test(word)),
  fc.integer({ min: -5, max: 105 }).map(String),
  fc.constantFrom('모두', '아무거나', '검', '제련', '무기만들기'),
)

// `!`로 시작하는 줄은 직전 명령 반복(passthrough)이라 첫 인자에서 뺀다.
const args = fc
  .array(argWord, { maxLength: 6 })
  .filter((words) => !(words[0] ?? '').startsWith('!'))

describe('interpretCommandLine — 제련·무기만들기 property', () => {
  it('동사 + 임의 인자 줄은 늘 forge:open{variant}이고 스키마를 통과한다', () => {
    fc.assert(
      fc.property(fc.constantFrom(...VERBS), args, ([verb, variant], words) => {
        const line = [...words, verb].join(' ')
        const result = interpretCommandLine(line)
        expect(result).toStrictEqual({ kind: 'command', command: { type: 'forge:open', variant } })
        if (result.kind === 'command') {
          expect(clientCommandSchema.safeParse(result.command).success).toBe(true)
        }
      }),
    )
  })
})
