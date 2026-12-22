// 칭호·칭호삭제·묘사 입력란 해석 property(title-description-commands 스펙 §3.10) — 세 동사로 풀리는 줄은
// 앞부분이 무엇이든 원문 거부이거나 clientCommandSchema를 통과하는 명령이다(bad_payload 없음, G5).
import fc from 'fast-check'
import {
  clientCommandSchema,
  DESCRIPTION_LINE_MAX_BYTES,
  legacyByteWidth,
  stripForbiddenNameChars,
  TITLE_DESCRIPTION_TEXT,
  TITLE_MAX_BYTES,
} from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { interpretCommandLine } from './interpretCommandLine.js'
import { tokenizeCommandLine } from './tokenizeCommandLine.js'

const TITLE_VERBS = ['칭호', '칭'] as const
const CLEAR_VERBS = ['칭호삭제', '칭호삭'] as const
const DESCRIPTION_VERBS = ['묘사', '묘'] as const

// 한글·ASCII·공백·탭·색 코드·숫자·이름 금지 문자·짝 없는 서로게이트.
const unit = fc.constantFrom(
  ...['가', 'a', 'Z', ' ', '\t', '{', '빨', '}', '#', '3', '\u3000'],
  ...['\u200D', '\u200E', '\u0007', '\u3164', '\uFEFF', '\uD83D', '\uDE00'],
)

// 동사 앞부분 — 폭 상한(78·31) 앞뒤가 고루 나오게 길이를 나눈다. `!`로 시작하면 직전 명령 반복이라 뺀다.
const head = fc
  .oneof(
    fc.string({ unit, maxLength: 32 }),
    fc.string({ unit, minLength: 40, maxLength: 90 }),
    fc.fullUnicodeString({ maxLength: 40 }),
    fc.string({ unit: fc.constantFrom(' ', '\u200D', '\u0007', '\uFEFF'), maxLength: 40 }),
  )
  .filter((text) => !text.startsWith('!'))

/** 동사만 있는 줄 또는 `<앞부분> <동사>` 줄 — 동사로 끝나므로 말하기 줄은 나오지 않는다. */
function lineOf(verbs: readonly string[]): fc.Arbitrary<string> {
  const verb = fc.constantFrom(...verbs)
  return fc.oneof(
    { weight: 1, arbitrary: verb },
    { weight: 20, arbitrary: fc.tuple(head, verb).map(([text, v]) => `${text} ${v}`) },
  )
}

/** 마지막 `' '` 앞 원문. */
function headOf(line: string): string {
  return line.slice(0, Math.max(line.lastIndexOf(' '), 0))
}

/** 결과가 명령이면 와이어 스키마를 통과하는지 확인하고 돌려준다. 거부면 문구를 돌려준다. */
function validated(line: string) {
  const result = interpretCommandLine(line)
  if (result.kind === 'passthrough') throw new Error(`passthrough다: ${JSON.stringify(line)}`)
  if (result.kind === 'reject') return result.message
  expect(clientCommandSchema.safeParse(result.command).success).toBe(true)
  return result.command
}

describe('interpretTitleDescription property', () => {
  it('칭호 줄은 폭 초과 거부·보기·원문 설정 중 하나다', () => {
    fc.assert(
      fc.property(lineOf(TITLE_VERBS), (line) => {
        const result = validated(line)
        if (typeof result === 'string') {
          expect(result).toBe(TITLE_DESCRIPTION_TEXT.titleTooLong)
          expect(legacyByteWidth(headOf(line))).toBeGreaterThan(TITLE_MAX_BYTES)
          return
        }
        if (result.type === 'character:showTitle') {
          const noArgs = tokenizeCommandLine(line).args.length === 0
          const invisible = stripForbiddenNameChars(headOf(line)).trim() === ''
          expect(noArgs || (invisible && legacyByteWidth(headOf(line)) <= TITLE_MAX_BYTES)).toBe(
            true,
          )
          return
        }
        expect(result).toStrictEqual({
          type: 'character:setTitle',
          title: stripForbiddenNameChars(headOf(line)),
        })
      }),
      { numRuns: 1000 },
    )
  })

  it('칭호삭제 줄은 늘 clearTitle이다', () => {
    fc.assert(
      fc.property(lineOf(CLEAR_VERBS), (line) => {
        expect(validated(line)).toStrictEqual({ type: 'character:clearTitle' })
      }),
      { numRuns: 300 },
    )
  })

  it('묘사 줄은 줄 폭 초과면 거부, 아니면 원문 몸통이나 지우기다', () => {
    fc.assert(
      fc.property(lineOf(DESCRIPTION_VERBS), (line) => {
        const result = validated(line)
        if (legacyByteWidth(line) > DESCRIPTION_LINE_MAX_BYTES) {
          expect(result).toBe(TITLE_DESCRIPTION_TEXT.descriptionTooLong)
          return
        }
        const body = stripForbiddenNameChars(headOf(line))
        expect(result).toStrictEqual({
          type: 'character:setDescription',
          description: body.trim() === '' ? '' : body,
        })
      }),
      { numRuns: 1000 },
    )
  })
})
