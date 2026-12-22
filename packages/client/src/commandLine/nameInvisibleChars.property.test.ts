// 이름 계열 입력란 → 와이어 property(name-invisible-char-hardening 스펙 §3.10, G5) — 보이지 않는 문자를 섞어도
// 명명·칭호·묘사·줄임말·우편·메모 줄이 만드는 명령은 모두 clientCommandSchema를 통과한다(bad_payload 없음).
import fc from 'fast-check'
import {
  clientCommandSchema,
  containsForbiddenNameChars,
  type ClientCommand,
} from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { interpretCommandLine } from './interpretCommandLine.js'

const NUM_RUNS = 500

// 새로 막는 문자·비 ASCII 공백·기존 금지 문자·제어문자·짝 없는 서로게이트.
const SPECIAL = [
  ...['\u2800', '\uFE0F', '\u{E0041}', '\u034F', '\u3000'],
  ...['\u200E', '\u200D', '\u0007', '\uD83D', '\uDE00'],
  // 사이의 금지 문자만 지우면 붙어서 태그 문자 U+E0041이 되는 반쪽 둘.
  ...['\uDB40', '\uDC41'],
]
const VISIBLE = ['가', '힣', '검', 'a', 'Z', '~', '3', '0', '#']

const mixedUnit = fc.constantFrom(...VISIBLE, ' ', '\t', ...SPECIAL)
// 보이는 글자가 없는 값이 자주 나오게 따로 둔다.
const invisibleUnit = fc.constantFrom(' ', '\t', ...SPECIAL)

const text = fc.oneof(
  fc.string({ unit: mixedUnit, maxLength: 20 }),
  fc.string({ unit: mixedUnit, minLength: 30, maxLength: 100 }),
  fc.string({ unit: invisibleUnit, maxLength: 90 }),
  fc.fullUnicodeString({ maxLength: 40 }),
)

// 첫 단어 — 물건·받는 사람·줄임말 이름 자리.
const word = fc.oneof(
  fc.constantFrom('검', '철수', 'Sword', '검#2'),
  fc.string({ unit: fc.constantFrom(...VISIBLE, ...SPECIAL), minLength: 1, maxLength: 20 }),
  fc.fullUnicodeString({ minLength: 1, maxLength: 8 }),
)

const ordinal = fc.constantFrom('', '1 ', '2 ', '007 ', '100 ')

/** `!`로 시작하면 직전 명령 반복이라 뺀다. */
function lineOf(head: fc.Arbitrary<string>, verb: string): fc.Arbitrary<string> {
  return head.map((h) => `${h} ${verb}`).filter((line) => !line.startsWith('!'))
}

const wordOnly = fc.tuple(word, ordinal).map(([w, n]) => `${w} ${n}`.trimEnd())
const wordAndText = fc.tuple(word, ordinal, text).map(([w, n, t]) => `${w} ${n}${t}`)

/** 줄이 만든 명령(와이어 통과 확인됨). 로컬 거부면 undefined, passthrough면 던진다. */
function wireCommandOf(line: string): ClientCommand | undefined {
  const result = interpretCommandLine(line)
  if (result.kind === 'passthrough') throw new Error(`passthrough다: ${JSON.stringify(line)}`)
  if (result.kind === 'reject') return undefined
  const parsed = clientCommandSchema.safeParse(result.command)
  if (!parsed.success) throw new Error(`bad_payload다: ${JSON.stringify(result.command)}`)
  return result.command
}

type CommandType = ClientCommand['type']

/** 줄이 만든 명령은 모두 와이어를 통과하고 expected(반드시 나온다)·rare(나올 수 있다) 중 하나다. */
function expectWireSafe(
  lines: fc.Arbitrary<string>,
  expected: readonly CommandType[],
  rare: readonly CommandType[] = [],
): void {
  const seen = new Set<string>()
  fc.assert(
    fc.property(lines, (line) => {
      const command = wireCommandOf(line)
      if (command === undefined) return
      expect([...expected, ...rare]).toContain(command.type)
      seen.add(command.type)
    }),
    { numRuns: NUM_RUNS },
  )
  // 모두 거부돼 빈 검사가 되지 않았는지 본다.
  expect([...seen]).toEqual(expect.arrayContaining([...expected]))
}

describe('이름 계열 입력란 줄은 bad_payload를 만들지 않는다', () => {
  it('명명 — 이름은 비었거나 보이는 글자가 있고 금지 문자가 없다', () => {
    let blank = 0
    let named = 0
    fc.assert(
      fc.property(lineOf(wordAndText, '명명'), (line) => {
        const command = wireCommandOf(line)
        if (command === undefined) return
        if (command.type !== 'item:rename') throw new Error(`item:rename이 아니다: ${command.type}`)
        expect(command.name === '' || command.name.trim() !== '').toBe(true)
        expect(containsForbiddenNameChars(command.name)).toBe(false)
        if (command.name === '') blank++
        else named++
      }),
      { numRuns: NUM_RUNS },
    )
    expect(blank).toBeGreaterThan(0)
    expect(named).toBeGreaterThan(0)
  })

  it('칭호', () => {
    expectWireSafe(lineOf(text, '칭호'), ['character:setTitle', 'character:showTitle'])
  })

  it('묘사', () => {
    expectWireSafe(lineOf(text, '묘사'), ['character:setDescription'])
  })

  it('줄임말 정의', () => {
    // 본문 자리가 비면 삭제, 첫 단어까지 공백·`#`·숫자뿐이면 목록이다.
    expectWireSafe(lineOf(wordAndText, '줄임말'), ['alias:define'], ['alias:delete', 'alias:list'])
  })

  it('줄임말 삭제', () => {
    // 단어 안의 `#`은 인자를 나눠 정의가 되기도 한다.
    expectWireSafe(lineOf(wordOnly, '줄임말'), ['alias:delete'], ['alias:define', 'alias:list'])
  })

  it('우편', () => {
    expectWireSafe(lineOf(wordAndText, '편지보내기'), ['mail:compose'])
  })

  it('메모', () => {
    expectWireSafe(lineOf(wordAndText, '메모'), ['memo:write'])
  })
})
