// 글쓰기 칸의 줄 나누기 property(web-client-compose-box 스펙 §3.2) — 나온 줄은 모두 와이어 스키마를 통과하고,
// 이어 붙이면 원문의 줄마다 금지 문자와 넘친 결합 문자를 지워 이은 것과 같다.
import fc from 'fast-check'
import {
  boardLineSchema,
  legacyByteWidth,
  mailLineSchema,
  stripForbiddenChatChars,
} from 'shared/protocol'
import { describe, expect, it } from 'vitest'
import { draftLines } from './composeDraft.js'

const CASES = [
  ['mail', mailLineSchema, 79],
  ['board', boardLineSchema, 255],
] as const

// 줄바꿈, 금지 문자, 짝 없는 서로게이트, 묶인 글자를 섞고 긴 토막으로 상한을 자주 넘긴다.
const piece = fc.oneof(
  fc.constantFrom('\n', '\r\n', '\r', '\u200B', '\u0007', '\uFEFF', '\uDB40', '\uDC41', '\uD83D'),
  fc.constantFrom(' ', '.', '가', '👨\u200D👩\u200D👧\u200D👦', '🇰🇷', '\u0301', '\u200D'),
  fc.fullUnicode(),
  fc
    .tuple(fc.constantFrom('a', '가', '😀', '\u0301', '👍🏽'), fc.integer({ min: 1, max: 300 }))
    .map(([unit, count]) => unit.repeat(count)),
)
const draftText = fc.array(piece, { maxLength: 25 }).map((pieces) => pieces.join(''))

describe('draftLines property', () => {
  it.each(CASES)('%s: 모든 줄이 줄 스키마를 통과한다', (kind, schema) => {
    fc.assert(
      fc.property(draftText, (text) => {
        for (const line of draftLines(kind, text)) {
          expect(schema.safeParse(line).success).toBe(true)
        }
      }),
    )
  })

  it.each(CASES)('%s: 글자를 잃거나 더하지 않고 끝에 빈 줄이 없다', (kind) => {
    fc.assert(
      fc.property(draftText, (text) => {
        const lines = draftLines(kind, text)
        // 이어진 결합 문자는 줄마다 따로 센다 — 글 전체를 한 번에 지우면 줄바꿈 양쪽의 결합 문자가 이어진다.
        const cleaned = text.split(/\r\n|\r|\n/).map((line) => stripForbiddenChatChars(line))
        expect(lines.join('')).toBe(cleaned.join(''))
        expect(lines.at(-1)).not.toBe('')
      }),
    )
  })

  it.each(CASES)('%s: 상한 안의 줄은 나누지 않고 빈 줄의 자리도 지킨다', (kind, _schema, max) => {
    const shortLine = fc
      .array(fc.constantFrom('가', 'a', ' ', '😀'), { maxLength: 60 })
      .map((chars) => chars.join(''))
      .filter((line) => legacyByteWidth(line) <= max)
    fc.assert(
      fc.property(fc.array(shortLine, { maxLength: 10 }), (source) => {
        expect(draftLines(kind, [...source, '끝', '', ''].join('\n'))).toEqual([...source, '끝'])
      }),
    )
  })
})
