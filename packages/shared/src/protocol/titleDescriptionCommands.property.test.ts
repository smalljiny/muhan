import { describe, it, expect } from 'vitest'
import * as fc from 'fast-check'
import {
  DESCRIPTION_MAX_BYTES,
  TITLE_MAX_BYTES,
  containsForbiddenNameChars,
  legacyByteWidth,
  playerTitleTextSchema,
  setDescriptionCommandSchema,
  storedDescriptionSchema,
  storedTitleSchema,
} from '../index.js'

/**
 * 와이어를 통과한 값은 언제나 저장 스키마도 통과한다(와이어 ⊂ 저장). 깨지면 서버가 받은 값을
 * 문서로 저장하지 못한다.
 */

// 금지 문자는 드물게, 폭 상한 경계를 넘나드는 길이로 섞는다.
const unit = fc.oneof(
  { weight: 40, arbitrary: fc.constantFrom('가', '힣', '검', '객') },
  { weight: 40, arbitrary: fc.constantFrom('a', 'Z', '{', '}', '1') },
  { weight: 15, arbitrary: fc.constant(' ') },
  { weight: 2, arbitrary: fc.constantFrom('😀', '\u3000') },
  { weight: 1, arbitrary: fc.constantFrom('\u0007', '\u200D', '\u3164', '\n') },
)
const text = (maxLength: number) => fc.string({ unit, maxLength, size: 'max' })
const bodySchema = setDescriptionCommandSchema.shape.description

/** 와이어 규칙을 스키마와 따로 다시 쓴 기대 판정. */
const isWireText = (value: string, maxBytes: number) =>
  legacyByteWidth(value) <= maxBytes && !containsForbiddenNameChars(value) && value.trim() !== ''

describe('칭호·묘사 와이어 ⊂ 저장', () => {
  it('칭호는 폭·금지 문자·빈칸 규칙과 같게 판정하고, 통과값은 저장 스키마도 통과한다', () => {
    fc.assert(
      fc.property(text(90), (title) => {
        const passed = playerTitleTextSchema.safeParse(title).success
        expect(passed).toBe(isWireText(title, TITLE_MAX_BYTES))
        if (passed) expect(storedTitleSchema.safeParse(title).success).toBe(true)
      }),
      { numRuns: 500 },
    )
  })

  it('묘사 몸통 통과값에 끝 공백을 붙인 저장값은 저장 스키마를 통과한다', () => {
    fc.assert(
      fc.property(text(34), (body) => {
        const passed = bodySchema.safeParse(body).success
        expect(passed).toBe(body === '' || isWireText(body, DESCRIPTION_MAX_BYTES))
        if (!passed) return
        const stored = body === '' ? '' : `${body} `
        expect(storedDescriptionSchema.safeParse(stored).success).toBe(true)
      }),
      { numRuns: 500 },
    )
  })
})
