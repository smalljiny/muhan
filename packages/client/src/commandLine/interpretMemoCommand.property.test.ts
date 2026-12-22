// 메모 입력란 해석 property(offline-memo-notes 스펙 §3.8) — `… 메모` 줄은 무엇이 와도 던지지 않고,
// 원문 거부이거나 clientCommandSchema를 통과하는 memo:write다(bad_payload 없음).
import fc from 'fast-check'
import {
  clientCommandSchema,
  legacyByteWidth,
  MEMO_LINE_MAX_BYTES,
  MEMO_TEXT,
  memoTextSchema,
  normalizeChatText,
  truncateLegacyBytes,
} from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { interpretCommandLine } from './interpretCommandLine.js'
import { tokenizeCommandLine } from './tokenizeCommandLine.js'

const NUM_RUNS = 500

// 공백이 없고 서수·`#`로 시작하지 않는 이름 — 본문이 이름 뒤 전체라 기대값을 바로 셈할 수 있다.
const plainRecipient = fc.oneof(
  fc.constantFrom('철수', 'Bob', '철수#2', '\u200b', '철\u200d수'),
  fc.string({
    unit: fc.constantFrom('가', 'a', 'B', '😀'),
    minLength: 1,
    maxLength: 80,
    size: 'max',
  }),
)
const recipient = fc.oneof(
  { weight: 2, arbitrary: plainRecipient.map((name) => ({ name, plain: true })) },
  {
    weight: 1,
    arbitrary: fc
      .string({ unit: 'binary', minLength: 1, maxLength: 6 })
      .map((name) => ({ name, plain: false })),
  },
)

// size를 주지 않으면 짧은 본문만 나와 80바이트 절단에 닿지 않는다.
const bodyUnit = fc.constantFrom(
  '가',
  '나',
  'a',
  'Z',
  ' ',
  '\t',
  '\u200d',
  '\u200e',
  '\u0007',
  '3',
  '#',
  '😀',
)
const body = fc.oneof(
  fc.string({ unit: bodyUnit, maxLength: 120, size: 'max' }),
  fc.string({ unit: 'binary', maxLength: 120, size: 'max' }),
)

// `!`로 시작하는 줄은 직전 명령 반복이라 메모 해석에 오지 않는다.
const memoLine = fc
  .tuple(recipient, body)
  .map(([{ name, plain }, text]) => ({ line: `${name} ${text} 메모`, text, plain }))
  .filter(({ line }) => !line.startsWith('!'))

describe('interpretMemoCommand property', () => {
  it('메모 줄은 원문 거부이거나 스키마를 통과하는 memo:write다', () => {
    let sent = 0
    let truncated = 0
    fc.assert(
      fc.property(memoLine, ({ line, text: rawText, plain }) => {
        const result = interpretCommandLine(line)
        if (result.kind === 'reject') {
          const tooFew = tokenizeCommandLine(line).args.length < 2
          expect(result.message).toBe(tooFew ? MEMO_TEXT.usage : MEMO_TEXT.noSuchUser)
          return
        }
        if (result.kind !== 'command' || result.command.type !== 'memo:write') {
          throw new Error(`memo:write가 아니다: ${JSON.stringify(result)}`)
        }
        const { text } = result.command
        expect(memoTextSchema.safeParse(text).success).toBe(true)
        expect(clientCommandSchema.safeParse(result.command).success).toBe(true)
        // 본문은 원문 줄을 정규화한 글자열의 연속 구간이다(대소문자·안쪽 공백 보존).
        const normalizedLine = normalizeChatText(line)
        expect(normalizedLine).toContain(text)
        if (plain) {
          expect(text).toBe(truncateLegacyBytes(normalizeChatText(rawText), MEMO_LINE_MAX_BYTES))
        }
        sent++
        // 마지막 글자가 2바이트면 79에서 멈출 수 있다.
        if (legacyByteWidth(text) >= MEMO_LINE_MAX_BYTES - 1) truncated++
      }),
      { numRuns: NUM_RUNS },
    )
    // 생성기가 송신과 80바이트 경계를 실제로 지나는지 확인한다.
    expect(sent).toBeGreaterThan(NUM_RUNS / 2)
    expect(truncated).toBeGreaterThan(NUM_RUNS / 20)
  })

  it('임의 줄에서 던지지 않는다', () => {
    const anyLine = fc.oneof(
      fc.string({ unit: 'binary', maxLength: 200, size: 'max' }),
      fc.string({ unit: 'binary', maxLength: 200, size: 'max' }).map((head) => `${head} 메모`),
    )
    fc.assert(
      fc.property(anyLine, (line) => {
        const result = interpretCommandLine(line)
        if (result.kind !== 'command' || result.command.type !== 'memo:write') return
        expect(clientCommandSchema.safeParse(result.command).success).toBe(true)
      }),
      { numRuns: NUM_RUNS },
    )
  })
})
