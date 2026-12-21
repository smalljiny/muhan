// 줄임말 치환·분할 불변식 property(command-aliases 계획 Story 7 T7.2, 스펙 §3.4·D10).
import fc from 'fast-check'
import { legacyByteWidth, type AliasEntry } from 'shared/protocol'
import { describe, expect, it } from 'vitest'
import { legacyWidth } from '../components/legacyPad.js'
import { expandAlias } from './expandAlias.js'
import { tokenizeCommandLine } from './tokenizeCommandLine.js'

// 한글·ASCII 대소문자·숫자·`$`·`;`·`*`·`!`·`.`·`?`·`#`·공백·이모지.
const ANY_CHARS = [
  '가',
  '공',
  'ㅈ',
  'a',
  'B',
  '1',
  '0',
  '$',
  ';',
  '*',
  '!',
  '.',
  '?',
  '#',
  ' ',
  '😀',
]
const anyText = (maxLength: number) =>
  fc.array(fc.constantFrom(...ANY_CHARS), { maxLength }).map((chars) => chars.join(''))

// 단어 글자 — 공백·`$`·`;`·말하기 끝 글자가 없다.
const WORD_CHARS = ['가', '공', 'ㅈ', 'a', 'b', 'x', '1', '*']
const word = fc
  .array(fc.constantFrom(...WORD_CHARS), { minLength: 1, maxLength: 6 })
  .map((chars) => chars.join(''))

const aliasEntry = fc.record({ name: anyText(8), body: anyText(40) })
const table = fc.array(aliasEntry, { maxLength: 5 })

/** 단어들 + 이름으로 끝나는 호출 줄 — 동사가 이름과 같다. */
const invocation = fc.record({
  name: word,
  args: fc.array(word, { maxLength: 20 }),
})
const lineOf = ({ name, args }: { name: string; args: readonly string[] }) =>
  [...args, name].join(' ')

describe('expandAlias property', () => {
  it('빈 표면 늘 null이다', () => {
    fc.assert(
      fc.property(anyText(40), (line) => {
        expect(expandAlias([], line)).toBeNull()
      }),
    )
  })

  it('결과가 null이 아니면 64개 이하, 조각은 비지 않고 `;`가 없으며 합친 폭이 255 이하다', () => {
    fc.assert(
      fc.property(table, anyText(300), invocation, (entries, body, call) => {
        const result = expandAlias([...entries, { name: call.name, body }], lineOf(call))
        if (result === null) return
        expect(result.length).toBeLessThanOrEqual(64)
        for (const segment of result) {
          expect(segment).not.toBe('')
          expect(segment).not.toContain(';')
        }
        expect(legacyByteWidth(result.join(';'))).toBeLessThanOrEqual(255)
      }),
    )
  })

  it('`$`가 없는 줄이면 결과 어디에도 `$`가 없다', () => {
    fc.assert(
      fc.property(table, anyText(60), invocation, (entries, body, call) => {
        const line = lineOf(call)
        const result = expandAlias([...entries, { name: call.name, body }], line)
        expect(result).not.toBeNull()
        for (const segment of result ?? []) expect(segment).not.toContain('$')
      }),
    )
  })

  it('본문에 `$`·`;`가 없으면 일치 시 [body]다', () => {
    const plainBody = fc
      .array(fc.constantFrom('가', 'a', ' ', '*', '1', '!'), { minLength: 1, maxLength: 60 })
      .map((chars) => chars.join(''))
    fc.assert(
      fc.property(plainBody, invocation, (body, call) => {
        expect(expandAlias([{ name: call.name, body }], lineOf(call))).toEqual([body])
      }),
    )
  })

  it('본문이 `$N`(1~16)이면 인자 머리의 N번째 단어 하나이거나 없을 때 []다', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 16 }), invocation, (n, call) => {
        const line = lineOf(call)
        // 기대값은 구현과 독립적으로 생성기의 인자 단어(공백 없는 비지 않은 단어)에서 꺼낸다.
        const nth = call.args[n - 1]
        const expected = nth === undefined ? [] : [nth]
        expect(expandAlias([{ name: call.name, body: `$${n}` }], line)).toEqual(expected)
      }),
    )
  })

  it('표에 줄의 동사와 같은 이름이 없으면 null이다', () => {
    fc.assert(
      fc.property(table, anyText(40), (entries, line) => {
        const verb = tokenizeCommandLine(line).verb
        const others: readonly AliasEntry[] = entries.filter((e) => e.name !== verb)
        expect(expandAlias(others, line)).toBeNull()
      }),
    )
  })

  it('shared legacyByteWidth와 client legacyWidth는 임의 문자열에서 같다', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'binary' }), (text) => {
        expect(legacyByteWidth(text)).toBe(legacyWidth(text))
      }),
    )
  })
})
