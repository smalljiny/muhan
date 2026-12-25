import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { renderPlayerTitle, type Character } from 'shared'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import {
  clearTitle,
  emittedDescription,
  emittedTitle,
  setDescription,
  setTitle,
  titleField,
} from './titleDescription.js'

/**
 * 칭호·묘사 순수 규칙(title-description-commands 스펙 §3.4·§3.5) — 원본 `set_title`·`clear_title`
 * (alias.c:322-370)과 `description`(command12.c:463-498)의 대조 표다. 행 이름의 T·X·D는 스펙 행 ID다.
 */

/** 이름 금지 문자 — 제어 문자(ESC)와 폭 없는 결합 문자(ZWJ). */
const ESC = '\u001b'
const ZWJ = '\u200d'
/** 겹쳐 쌓을 수 있는 결합 문자. */
const ACUTE = '\u0301'

/** 입력이 그대로이고, 바뀐 필드 밖의 값이 참조까지 같은지 본다. */
function expectOnlyFieldChanged(
  before: Character,
  snapshot: Character,
  after: Character,
  field: 'title' | 'description',
): void {
  expect(before).toEqual(snapshot)
  expect(Object.hasOwn(before, field)).toBe(Object.hasOwn(snapshot, field))
  expect(after).not.toBe(before)
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]) as Set<keyof Character>
  keys.delete(field)
  for (const key of keys) expect(after[key]).toBe(before[key])
}

describe('setTitle', () => {
  it.each([
    ['T3 alias.c:339-342 앞·안쪽·끝 공백', '  {빨무한 대전 '], // alias.c:339-342
    ['T3 alias.c:339-342 색 표지와 닫는 괄호', '{빨무한}검객'], // alias.c:339-342
  ])('%s을 원문 그대로 저장한다', (_name, title) => {
    expect(setTitle(makeCharacter(), title).title).toBe(title)
  })

  it('T3 alias.c:339-342 이미 있는 칭호를 덮어쓴다', () => {
    const char = makeCharacter({ title: '옛 칭호' })
    expect(setTitle(char, '새 칭호').title).toBe('새 칭호') // alias.c:339-342
  })

  it('입력 문서를 바꾸지 않고 title만 바꾼다', () => {
    const char = makeCharacter()
    const snapshot = structuredClone(char)
    expectOnlyFieldChanged(char, snapshot, setTitle(char, '검객'), 'title')
  })
})

describe('clearTitle', () => {
  it.each([
    ['X1 alias.c:359-363 키 부재', makeCharacter()], // alias.c:359-363
    ['X1 alias.c:359-363 빈 문자열', makeCharacter({ title: '' })], // alias.c:359-363
  ])('%s면 거부한다', (_name, char) => {
    expect(clearTitle(char)).toEqual({ ok: false, reason: 'not-set' })
  })

  it('X2 alias.c:364-366 칭호가 있으면 키를 남기고 빈 문자열을 대입한다', () => {
    const char = makeCharacter({ title: '{빨무한}검객' })
    const result = clearTitle(char)
    expect(result).toEqual({ ok: true, character: { ...char, title: '' } }) // alias.c:364-366
    expect(result.ok && Object.hasOwn(result.character, 'title')).toBe(true)
  })

  it('입력 문서를 바꾸지 않고 title만 바꾼다', () => {
    const char = makeCharacter({ title: '검객', description: '웃으며 ' })
    const snapshot = structuredClone(char)
    const result = clearTitle(char)
    if (!result.ok) throw new Error('칭호가 있으므로 거부되면 안 된다')
    expectOnlyFieldChanged(char, snapshot, result.character, 'title')
  })
})

describe('setDescription', () => {
  it.each([
    ['D2 command12.c:480-485 빈 몸통은 지운다', '', ''], // command12.c:480-485
    ['D4 command12.c:492-495 끝에 공백 하나를 붙인다', '웃으며', '웃으며 '], // command12.c:492-495
    ['D4 command12.c:492-495 더 친 끝 공백을 자르지 않는다', '웃으며 ', '웃으며  '], // command12.c:492-495
    ['D4 command12.c:492-495 앞·안쪽 공백을 둔다', '  크게  웃으며', '  크게  웃으며 '], // command12.c:492-495
  ])('%s', (_name, body, expected) => {
    const char = makeCharacter({ description: '옛 묘사 ' })
    expect(setDescription(char, body).description).toBe(expected)
  })

  it.each([
    ['설정', '웃으며'],
    ['지우기', ''],
  ])('%s — 입력 문서를 바꾸지 않고 description만 바꾼다', (_name, body) => {
    const char = makeCharacter({ title: '검객', description: '옛 묘사 ' })
    const snapshot = structuredClone(char)
    expectOnlyFieldChanged(char, snapshot, setDescription(char, body), 'description')
  })
})

describe('emittedTitle · titleField', () => {
  it.each<[string, Partial<Character>]>([
    ['키 부재', {}],
    ['빈 문자열', { title: '' }],
    ['공백뿐', { title: '  ' }],
    ['금지 문자를 지우면 공백뿐', { title: ` ${ESC}${ZWJ} ` }],
  ])('%s면 칭호가 없고 키를 만들지 않는다', (_name, overrides) => {
    const char = makeCharacter(overrides)
    expect(emittedTitle(char)).toBeUndefined()
    expect(Object.keys(titleField(char))).toHaveLength(0)
  })

  it.each([
    ['색 표지가 든 칭호는 그대로', '{빨무한}검객', '{빨무한}검객'],
    ['앞뒤 공백은 그대로', ' 검객 ', ' 검객 '],
    ['금지 문자는 지운다', `검${ESC}객${ZWJ}`, '검객'],
    ['이어진 결합 문자는 셋까지만 남긴다', `검${ACUTE.repeat(5)}객`, `검${ACUTE.repeat(3)}객`],
  ])('%s', (_name, title, expected) => {
    const char = makeCharacter({ title })
    expect(emittedTitle(char)).toBe(expected)
    expect(titleField(char)).toEqual({ title: expected })
  })
})

describe('emittedTitle — 화면이 지우는 색 표지 사이의 결합 문자', () => {
  const three = ACUTE.repeat(3)

  it.each([
    ['닫는 괄호를 끼워도 셋까지다', `검${`${three}}`.repeat(3)}객`, `검${three}}}}객`],
    ['색 표지를 끼워도 셋까지다', `검${`${three}{빨`.repeat(2)}객`, `검${three}{빨{빨객`],
    [
      '표지 사이에 하나씩 끼워도 셋까지다',
      `검${`${ACUTE}}`.repeat(5)}`,
      `검${`${ACUTE}}`.repeat(3)}}}`,
    ],
    ['화면에 남는 여는 괄호는 구간을 끊는다', `검${three}{${three}`, `검${three}{${three}`],
  ])('%s', (_name, title, expected) => {
    expect(emittedTitle(makeCharacter({ title }))).toBe(expected)
  })

  it('그린 칭호에는 결합 문자가 넷 이상 이어지지 않는다', () => {
    const piece = fc.constantFrom(ACUTE, ACUTE, ACUTE, '}', '{', '빨', '{빨', '검', ' ')
    fc.assert(
      fc.property(fc.array(piece, { maxLength: 30, size: 'max' }), (pieces) => {
        const title = emittedTitle(makeCharacter({ title: pieces.join('') })) ?? ''
        expect(renderPlayerTitle(title, false)).not.toMatch(/\p{M}{4}/u)
      }),
      { numRuns: 1000 },
    )
  })
})

describe('emittedDescription', () => {
  it('키가 없으면 빈 문자열이다', () => {
    expect(emittedDescription(makeCharacter())).toBe('')
  })

  it.each([
    ['빈 문자열', '', ''],
    ['끝 공백은 그대로', '웃으며 ', '웃으며 '],
    ['금지 문자는 지운다', `웃${ESC}으${ZWJ}며 `, '웃으며 '],
    ['이어진 결합 문자는 셋까지만 남긴다', `웃${ACUTE.repeat(5)}음 `, `웃${ACUTE.repeat(3)}음 `],
  ])('%s', (_name, description, expected) => {
    expect(emittedDescription(makeCharacter({ description }))).toBe(expected)
  })
})
