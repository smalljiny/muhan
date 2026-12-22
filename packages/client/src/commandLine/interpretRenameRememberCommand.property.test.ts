// 명명·기억 입력란 해석 property(item-rename-stone-memory 스펙 §3.10) — `… 명명`·`… 기억` 줄은 인자가 무엇이든
// 원본 거부 문구이거나 clientCommandSchema를 통과하는 item:rename·item:remember다(bad_payload 없음).
// 명명의 서수·이름은 테스트 안의 참조 모델(command8.c:1043-1083 원문 재해석을 정규식으로 옮긴 것)과 같다.
import fc from 'fast-check'
import {
  clientCommandSchema,
  ITEM_RENAME_MAX_BYTES,
  RENAME_REMEMBER_TEXT,
  stripForbiddenNameChars,
  truncateLegacyBytes,
} from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { isOrdinalInRange } from './argForms.js'
import { interpretCommandLine } from './interpretCommandLine.js'
import { tokenizeCommandLine } from './tokenizeCommandLine.js'

/** 참조 모델 — 마지막 `' '` 앞부분에서 앞 공백·첫 단어·공백·숫자 열(서수)·공백을 건너뛴 나머지가 이름이다. */
const RENAME_HEAD_RE =
  /^[ \t\n\v\f\r]*[^ \t\n\v\f\r]*[ \t\n\v\f\r]*([0-9]*)[ \t\n\v\f\r]*([\s\S]*)$/

function referenceRename(line: string): { ordinal: number; rawName: string } {
  const lastSpace = line.lastIndexOf(' ')
  const head = lastSpace < 0 ? '' : line.slice(0, lastSpace)
  const [, digits = '', rawName = ''] = RENAME_HEAD_RE.exec(head) ?? []
  return { ordinal: digits === '' ? 1 : Number(digits), rawName }
}

function normalizeName(raw: string): string {
  const cut = truncateLegacyBytes(stripForbiddenNameChars(raw), ITEM_RENAME_MAX_BYTES)
  return cut.trim() === '' ? '' : cut
}

// 물건 단어 — 한글·ASCII·임의 유니코드·`#` 서수 붙은 단어.
const word = fc.oneof(
  fc.constantFrom('검', '초인', '돌', 'Sword', '검#2', '돌#100'),
  fc.string({ unit: fc.constantFrom('가', '나', 'a', 'B'), minLength: 1, maxLength: 40 }),
  fc.fullUnicodeString({ minLength: 1, maxLength: 6 }),
)

// 서수 조각 — 없음·0·100 이상·앞 0·거대 숫자 포함.
const ordinalPiece = fc.option(
  fc.oneof(
    fc.integer({ min: 0, max: 200 }).map(String),
    fc.constantFrom('007', '99', '100', '99999999999999999999'),
  ),
  { nil: undefined },
)

// 이름 — 한글·공백·탭·금지 문자(ZWJ·LRM·제어문자)·긴 이름·숫자로 시작하는 이름.
const nameUnit = fc.constantFrom('가', 'a', 'Z', ' ', '\t', '\u200D', '\u200E', '\u0007', '3', '#')
const namePiece = fc.oneof(
  fc.string({ unit: nameUnit, minLength: 0, maxLength: 100 }),
  fc.fullUnicodeString({ maxLength: 12 }),
)

const renameLine = fc
  .tuple(word, ordinalPiece, namePiece)
  .map(([w, n, name]) => [w, ...(n === undefined ? [] : [n]), name, '명명'].join(' '))
  .filter((line) => !line.startsWith('!'))

const rememberLine = fc
  .tuple(word, ordinalPiece)
  .map(([w, n]) => [w, ...(n === undefined ? [] : [n]), '기억'].join(' '))
  .filter((line) => !line.startsWith('!'))

describe('interpretRenameRememberCommand property', () => {
  it('명명 줄은 원본 거부이거나 참조 모델과 같은 서수·이름의 item:rename이다', () => {
    fc.assert(
      fc.property(renameLine, (line) => {
        const result = interpretCommandLine(line)
        const model = referenceRename(line)
        const argCount = tokenizeCommandLine(line).args.length
        if (result.kind === 'reject') {
          const expected =
            argCount < 2 ? RENAME_REMEMBER_TEXT.renameUsage : RENAME_REMEMBER_TEXT.noSuchObject
          expect(result.message).toBe(expected)
          if (argCount >= 2) expect(isOrdinalInRange(model.ordinal)).toBe(false)
          return
        }
        expect(result.kind).toBe('command')
        if (result.kind !== 'command' || result.command.type !== 'item:rename') {
          throw new Error(`item:rename이 아니다: ${JSON.stringify(result)}`)
        }
        expect(clientCommandSchema.safeParse(result.command).success).toBe(true)
        expect(result.command.ordinal ?? 1).toBe(model.ordinal)
        expect(result.command.name).toBe(normalizeName(model.rawName))
      }),
      { numRuns: 500 },
    )
  })

  it('이름 정규화는 멱등이다', () => {
    fc.assert(
      fc.property(namePiece, (raw) => {
        const once = normalizeName(raw)
        expect(normalizeName(once)).toBe(once)
      }),
      { numRuns: 500 },
    )
  })

  it('기억 줄은 원본 거부이거나 스키마를 통과하는 item:remember다', () => {
    const rejects = new Set<string>([
      RENAME_REMEMBER_TEXT.rememberUsage,
      RENAME_REMEMBER_TEXT.noSuchObject,
    ])
    fc.assert(
      fc.property(rememberLine, (line) => {
        const result = interpretCommandLine(line)
        if (result.kind === 'reject') {
          expect(rejects.has(result.message)).toBe(true)
          return
        }
        expect(result.kind).toBe('command')
        if (result.kind !== 'command') return
        expect(result.command.type).toBe('item:remember')
        expect(clientCommandSchema.safeParse(result.command).success).toBe(true)
      }),
      { numRuns: 500 },
    )
  })
})
