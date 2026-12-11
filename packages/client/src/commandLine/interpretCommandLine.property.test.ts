// 명령 줄 해석 property(스펙 §3.6·D12) — 임의 입력에서 던지지 않고, 만든 명령은 늘 클라이언트 명령
// 스키마를 통과하며, 로컬 거부 문구는 원본 문구 표 안에 있다.
import fc from 'fast-check'
import { clientCommandSchema } from 'shared/protocol'
import { describe, expect, it } from 'vitest'
import { ITEM_LOCAL_REJECT } from './interpretItemCommand.js'
import { interpretCommandLine } from './interpretCommandLine.js'

const REJECT_MESSAGES: ReadonlySet<string> = new Set(Object.values(ITEM_LOCAL_REJECT))

const ITEM_VERBS = ['주워', '주', '가져', '꺼내', '꺼', '버려', '버', '넣어', '넣', '가']
const WORD_PARTS = [
  '사과',
  '보따리',
  '냥',
  '모두',
  '모든',
  '100',
  '0',
  '-',
  '-1',
  '99',
  '100000000000000000000',
  '#',
  'A',
  '😀',
]

// 아이템 동사·냥·모두·모든·숫자·#·-·공백을 섞은 문장.
const itemSentence = fc
  .tuple(
    fc.array(
      fc.oneof(
        fc.constantFrom(...WORD_PARTS),
        fc.string({ maxLength: 40 }),
        fc.integer().map(String),
      ),
      { maxLength: 9 },
    ),
    fc.constantFrom(' ', '  ', '#', ' # '),
    fc.constantFrom(...ITEM_VERBS),
    // 말하기 끝 글자는 passthrough라 아이템 해석을 밟지 않는다 — 빈 끝을 대부분으로 둔다.
    fc.oneof(
      { arbitrary: fc.constant(''), weight: 9 },
      { arbitrary: fc.constantFrom(' ', '.', '!', '?'), weight: 1 },
    ),
  )
  .map(([parts, sep, verb, tail]) => `${parts.join(sep)} ${verb}${tail}`)

function assertWellFormed(line: string): void {
  const result = interpretCommandLine(line)
  if (result.kind === 'command') {
    expect(clientCommandSchema.safeParse(result.command).success).toBe(true)
  } else if (result.kind === 'reject') {
    expect(REJECT_MESSAGES.has(result.message)).toBe(true)
  }
}

describe('interpretCommandLine properties', () => {
  it('never throws and yields schema-valid commands for arbitrary strings', () => {
    fc.assert(fc.property(fc.string(), assertWellFormed), { numRuns: 500 })
    fc.assert(fc.property(fc.fullUnicodeString(), assertWellFormed), { numRuns: 500 })
  })

  it('never throws and yields schema-valid commands for item-like sentences', () => {
    fc.assert(fc.property(itemSentence, assertWellFormed), { numRuns: 2000 })
  })
})
