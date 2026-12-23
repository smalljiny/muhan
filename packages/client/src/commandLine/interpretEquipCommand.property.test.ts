// 착용 동사 해석 property(스펙 §3.5 T-C2) — 다섯 동사 문장의 명령은 늘 클라이언트 명령 스키마를 통과하고,
// 지목 형태가 결과 종류에 맞으며(이름 지목은 잘린 첫 인자, `모두`는 all만), 거부 문구는 고정 문구이거나
// 잘린 첫 인자로 만든 보간 문구와 정확히 같다. 판정은 정규식 없이 문자열 비교로 한다.
import fc from 'fast-check'
import { clientCommandSchema, type ClientCommand } from 'shared/protocol'
import { withJosa } from 'shared/naming'
import { describe, expect, it } from 'vitest'
import { truncateTarget } from './argForms.js'
import { interpretCommandLine } from './interpretCommandLine.js'
import { EQUIP_LOCAL_REJECT } from './interpretEquipCommand.js'
import { tokenizeCommandLine, type ParsedArg } from './tokenizeCommandLine.js'

const FIXED_REJECTS: ReadonlySet<string> = new Set(Object.values(EQUIP_LOCAL_REJECT))
const EQUIP_VERBS = ['입어', '벗어', '무장', '쥐어', '장비'] as const
const LINE_SEPARATORS = ['\u2028', '\u2029', '\n'] as const

// 이름 조각 — 임의 유니코드와 줄 구분자를 섞는다(토크나이저는 줄 구분자를 이름에 남긴다).
const mixedName = fc
  .array(fc.oneof(fc.fullUnicodeString({ maxLength: 8 }), fc.constantFrom(...LINE_SEPARATORS)), {
    minLength: 1,
    maxLength: 6,
  })
  .map((parts) => parts.join(''))

// 길이 30~40 이름 — 32자 절단 경계와 서로게이트 쌍 절단을 밟는다.
const longName = fc
  .array(fc.constantFrom('가', '나', 'a', '😀', '\u2028'), { minLength: 30, maxLength: 40 })
  .map((chars) => chars.join(''))

const firstArg = fc.oneof(mixedName, longName, fc.constant('모두'))
const ordinalPart = fc.option(fc.integer({ min: -5, max: 105 }), { nil: undefined })

const equipSentence = fc
  .tuple(fc.constantFrom(...EQUIP_VERBS), firstArg, ordinalPart)
  .map(([verb, name, ordinal]) =>
    ordinal === undefined ? `${name} ${verb}` : `${name} ${ordinal} ${verb}`,
  )
  // `!`로 시작하는 줄은 직전 명령 반복이라 해석 전에 passthrough다(진입점 규칙, 이 property 범위 밖).
  .filter((line) => !line.startsWith('!'))

/** 해석기와 독립으로 줄을 토큰화해 첫 인자를 얻는다. */
function firstParsedArg(line: string): ParsedArg | undefined {
  return tokenizeCommandLine(line).args[0]
}

/** 이름 지목 서수 — 입력 서수 1이면 키 없음, 2 이상이면 그 값. */
function expectOrdinal(command: ClientCommand, first: ParsedArg): void {
  if (first.ordinal === 1) expect(command).not.toHaveProperty('ordinal')
  else expect(command).toHaveProperty('ordinal', first.ordinal)
}

function expectWearOrRemoveForm(command: ClientCommand, first: ParsedArg): void {
  if ('all' in command && command.all === true) {
    expect(truncateTarget(first.word)).toBe('모두')
    expect(command).not.toHaveProperty('target')
    expect(command).not.toHaveProperty('ordinal')
    return
  }
  expect(command).toHaveProperty('target', truncateTarget(first.word))
  expect(command).not.toHaveProperty('all')
  expectOrdinal(command, first)
}

function expectNamedForm(command: ClientCommand, first: ParsedArg): void {
  expect(command).toHaveProperty('target', truncateTarget(first.word))
  expect(command).not.toHaveProperty('all')
  expectOrdinal(command, first)
}

function expectCommandForm(command: ClientCommand, line: string): void {
  expect(clientCommandSchema.safeParse(command).success).toBe(true)
  if (command.type === 'equipment:list') return
  const first = firstParsedArg(line)
  expect(first).toBeDefined()
  if (!first) return
  if (command.type === 'item:wear' || command.type === 'item:remove') {
    expectWearOrRemoveForm(command, first)
  } else {
    expectNamedForm(command, first)
  }
}

function expectRejectMessage(message: string, line: string): void {
  if (FIXED_REJECTS.has(message)) return
  const first = firstParsedArg(line)
  expect(first).toBeDefined()
  if (!first) return
  const name = truncateTarget(first.word)
  expect(message).toBe(`당신은 ${withJosa(name, '을/를')} 가지고 있지 않습니다.`)
}

function assertEquipWellFormed(line: string): void {
  const result = interpretCommandLine(line)
  expect(result.kind).not.toBe('passthrough')
  if (result.kind === 'command') expectCommandForm(result.command, line)
  else if (result.kind === 'reject') expectRejectMessage(result.message, line)
}

describe('interpretEquipCommand properties', () => {
  it('장비 동사 문장은 스키마 통과 명령 또는 원문 거부로 풀린다', () => {
    fc.assert(fc.property(equipSentence, assertEquipWellFormed), { numRuns: 3000 })
  })
})
