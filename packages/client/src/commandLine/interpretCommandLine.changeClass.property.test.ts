// 입력란 직업전환 property(class-change-command D16) — 원본 change_class(command7.c:1111)는 cmnd 인자를
// 읽지 않으므로, 어떤 인자 조각을 앞에 두어도 줄은 passthrough·로컬 거부가 아닌 progress:classChangeOpen
// 명령이 되고 클라이언트 명령 스키마를 통과한다(bad_payload가 생기지 않는다).
import fc from 'fast-check'
import { clientCommandSchema } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { interpretCommandLine } from './interpretCommandLine.js'

const WORD_PARTS = ['철수', '사과', '마법사', '검사', 'abc', '-', '가'.repeat(40)]

// 한글·영문·숫자·공백을 섞은 인자 조각. `!`로 시작하는 줄은 반복 passthrough라 쓰지 않는다.
const argPart: fc.Arbitrary<string> = fc.oneof(
  fc.constantFrom(...WORD_PARTS),
  fc.integer().map(String),
  fc
    .array(fc.constantFrom('가', '나', '직', '업', '전', '환', 'a', 'Z', '1', '9', ' '), {
      minLength: 1,
      maxLength: 12,
    })
    .map((chars) => chars.join('')),
)

// 오라클 표에서 `직`으로 시작하는 항목은 직업전환 하나라 접두 약어도 같은 동사로 풀린다.
const changeClassVerb = fc.constantFrom('직업전환', '직업전', '직업', '직')

const changeClassLine: fc.Arbitrary<string> = fc
  .tuple(fc.array(argPart, { maxLength: 4 }), changeClassVerb)
  .map(([parts, verb]) => (parts.length === 0 ? verb : `${parts.join(' ')} ${verb}`))

describe('interpretCommandLine change_class property', () => {
  it('인자 조각 0~4개 + 직업전환(접두 약어 포함) 줄은 늘 스키마를 통과하는 progress:classChangeOpen이다', () => {
    fc.assert(
      fc.property(changeClassLine, (line) => {
        const result = interpretCommandLine(line)
        expect(result.kind).toBe('command')
        if (result.kind !== 'command') return
        expect(result.command).toStrictEqual({ type: 'progress:classChangeOpen' })
        expect(clientCommandSchema.safeParse(result.command).success).toBe(true)
      }),
      { numRuns: 1000 },
    )
  })
})
