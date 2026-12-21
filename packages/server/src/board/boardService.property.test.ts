import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import {
  BOARD_LINE_MAX_BYTES,
  BOARD_MAX_LINES,
  BOARD_NUMBER_MAX,
  BOARD_TITLE_MAX_BYTES,
  CHARACTER_NAME_MAX,
  boardArticleEventSchema,
  boardListingEventSchema,
  legacyByteWidth,
} from 'shared'
import type { StoredBoardPost } from './boardStore.js'
import { toArticle, toListingEntry } from './boardService.js'

/**
 * 송출 정규화 property(#338·#356) — 저장 경계 스키마(구조·길이만)를 통과한 임의 문서가
 * 금지 문자·서로게이트·제어 문자를 담아도 `toListingEntry`·`toArticle` 결과는 항상
 * `board:listing`·`board:article` 이벤트 스키마를 통과한다.
 */

const RUNS = { numRuns: 2000 }

/** 금지 문자·결합 문자·서로게이트·한글이 자주 나오는 문자 하나. */
const charArb = fc.oneof(
  fc.constantFrom(
    '\u0007',
    '\u0000',
    '\u007F',
    '\u0085',
    '\u200B',
    '\u200C',
    '\u200D',
    '\u202E',
    '\u2028',
    '\uFEFF',
    '\u3164',
    '\uD800',
    '\uDC00',
  ),
  fc.constantFrom(' ', 'a', '가', '😀'),
  fc.string({ unit: 'binary', minLength: 1, maxLength: 1 }),
)

/** 원본 바이트 폭 maxBytes 이하(저장 경계 스키마와 같은 조건) 문자열. */
function boundedText(maxBytes: number, minLength = 0): fc.Arbitrary<string> {
  return fc
    .array(charArb, { minLength, maxLength: maxBytes })
    .map((chars) => chars.join(''))
    .filter(
      (text) =>
        text.length <= maxBytes && legacyByteWidth(text) <= maxBytes && text.length >= minLength,
    )
}

const nameArb = fc
  .array(charArb, { minLength: 1, maxLength: CHARACTER_NAME_MAX })
  .map((chars) => chars.join(''))
  .filter((name) => name.length >= 1 && name.length <= CHARACTER_NAME_MAX)

const postArb: fc.Arbitrary<StoredBoardPost> = fc
  .record({
    number: fc.integer({ min: 1, max: BOARD_NUMBER_MAX }),
    authorName: nameArb,
    postedAt: fc.integer({ min: 0, max: 8_640_000_000_000 }),
    readnum: fc.integer({ min: -1_000_000, max: 1_000_000 }),
    title: boundedText(BOARD_TITLE_MAX_BYTES, 1),
    lines: fc.array(boundedText(BOARD_LINE_MAX_BYTES), { maxLength: BOARD_MAX_LINES }),
  })
  .map((raw) => ({
    _id: `100:${raw.number}`,
    board: 100,
    number: raw.number,
    authorId: 'c-author',
    authorName: raw.authorName,
    postedAt: new Date(raw.postedAt),
    lineCount: raw.lines.length,
    readnum: raw.readnum,
    title: raw.title,
    lines: raw.lines,
  }))

describe('송출 정규화 property', () => {
  it('toListingEntry 결과는 항상 board:listing 스키마를 통과한다', () => {
    fc.assert(
      fc.property(postArb, (post) => {
        const event = { type: 'board:listing', entries: [toListingEntry(post)] }
        expect(boardListingEventSchema.safeParse(event).success).toBe(true)
      }),
      RUNS,
    )
  })

  it('toArticle 결과는 항상 board:article 스키마를 통과한다', () => {
    fc.assert(
      fc.property(postArb, (post) => {
        expect(boardArticleEventSchema.safeParse(toArticle(post)).success).toBe(true)
      }),
      RUNS,
    )
  })
})
