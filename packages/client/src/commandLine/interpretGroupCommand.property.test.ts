// 추종·그룹 입력란 해석 property(follow-group-commands 스펙 §3.12) — 동사가 일곱 입력 중 하나인 줄은 무엇이
// 와도 passthrough가 아니고, 로컬 거부 문구이거나 clientCommandSchema를 통과하는 명령이다(bad_payload 없음).
import fc from 'fast-check'
import { CHAT_TEXT_MAX, clientCommandSchema } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { interpretCommandLine } from './interpretCommandLine.js'
import { GROUP_LOCAL_REJECT } from './interpretGroupCommand.js'

const NUM_RUNS = 1000
const REJECT_MESSAGES: ReadonlySet<string> = new Set(Object.values(GROUP_LOCAL_REJECT))

const VERB_COMMAND_TYPES: Readonly<Record<string, string>> = {
  따라: 'group:follow',
  내보내: 'group:lose',
  그룹: 'group:list',
  무리: 'group:list',
  그룹말: 'group:say',
  무리말: 'group:say',
  '=': 'group:say',
}

const word = fc.oneof(
  fc.constantFrom('나', '철수', 'Bob', '모두', '0', '1', '99', '100', '-1', '#', '\t', '\u200b'),
  fc.string({ unit: 'binary', maxLength: 40, size: 'max' }),
)
const head = fc.oneof(
  { weight: 4, arbitrary: fc.array(word, { maxLength: 9 }).map((words) => words.join(' ')) },
  // 인자 없음과 서수 범위 밖 — 아래 갈래 확인이 우연에 기대지 않게 한다.
  { weight: 1, arbitrary: fc.constantFrom('', '철수 0', '철수 100') },
  // 이름 절단과 본문 상한 앞뒤.
  { weight: 1, arbitrary: fc.integer({ min: 31, max: 33 }).map((n) => '😀'.repeat(n)) },
  {
    weight: 1,
    arbitrary: fc
      .integer({ min: CHAT_TEXT_MAX - 2, max: CHAT_TEXT_MAX + 2 })
      .map((n) => '가'.repeat(n)),
  },
)

// `!`로 시작하는 줄은 직전 명령 반복이라 동사 해석에 오지 않는다.
const groupLine = fc
  .tuple(head, fc.constantFrom(...Object.keys(VERB_COMMAND_TYPES)))
  .map(([text, verb]) => ({ line: `${text} ${verb}`, verb }))
  .filter(({ line }) => !line.startsWith('!'))

describe('interpretGroupCommand property', () => {
  it('추종·그룹 줄은 로컬 거부이거나 스키마를 통과하는 그 동사의 명령이다', () => {
    const seen = new Set<string>()
    fc.assert(
      fc.property(groupLine, ({ line, verb }) => {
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
    // 생성기가 명령 네 종류와 거부 문구를 모두 지나는지 확인한다.
    expect(seen).toEqual(new Set([...Object.values(VERB_COMMAND_TYPES), ...REJECT_MESSAGES]))
  })
})
