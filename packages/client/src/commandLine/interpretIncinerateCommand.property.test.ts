// 태워·소각 입력란 해석 property(item-burn-appraise 스펙 §3.4·D12) — 임의 인자 + `태워`·`소각` 줄은
// INCINERATE_LOCAL_REJECT 문구로 거부되거나, clientCommandSchema를 통과하는 item:incinerate 명령이 된다
// (서버 bad_payload를 부르는 형태가 없다).
import fc from 'fast-check'
import { clientCommandSchema } from 'shared/protocol'
import { describe, expect, it } from 'vitest'
import { interpretCommandLine } from './interpretCommandLine.js'
import { INCINERATE_LOCAL_REJECT } from './interpretIncinerateCommand.js'

const FIXED_REJECTS: ReadonlySet<string> = new Set(Object.values(INCINERATE_LOCAL_REJECT))
const LINE_SEPARATORS = ['\u2028', '\u2029', '\n'] as const

// 이름 조각 — 임의 유니코드와 줄 구분자를 섞는다.
const mixedName = fc
  .array(fc.oneof(fc.fullUnicodeString({ maxLength: 8 }), fc.constantFrom(...LINE_SEPARATORS)), {
    minLength: 1,
    maxLength: 6,
  })
  .map((parts) => parts.join(''))

// 길이 30~40 이름 — 32자 절단 경계와 서로게이트 쌍 절단을 밟는다.
const longName = fc
  .array(fc.constantFrom('가', '나', 'a', '😀', '냥'), { minLength: 30, maxLength: 40 })
  .map((chars) => chars.join(''))

const word = fc.oneof(mixedName, longName, fc.constantFrom('모두', '모든사과', '100냥'))
const ordinalPart = fc.option(fc.integer({ min: -5, max: 105 }), { nil: undefined })
const arg = fc
  .tuple(word, ordinalPart)
  .map(([name, ordinal]) => (ordinal === undefined ? name : `${name} ${ordinal}`))

const incinerateLine = fc
  .tuple(fc.array(arg, { minLength: 0, maxLength: 4 }), fc.constantFrom('태워', '소각'))
  .map(([args, verb]) => [...args, verb].join(' '))
  // `!`로 시작하는 줄은 직전 명령 반복이라 해석 전에 passthrough다(진입점 규칙, 이 property 범위 밖).
  .filter((line) => !line.startsWith('!'))

describe('interpretIncinerateCommand property', () => {
  it('태워·소각 줄은 INCINERATE_LOCAL_REJECT 문구이거나 스키마를 통과하는 태워 명령이다', () => {
    fc.assert(
      fc.property(incinerateLine, (line) => {
        const result = interpretCommandLine(line)
        if (result.kind === 'reject') {
          expect(FIXED_REJECTS.has(result.message)).toBe(true)
          return
        }
        expect(result.kind).toBe('command')
        if (result.kind !== 'command') return
        expect(result.command.type).toBe('item:incinerate')
        expect(clientCommandSchema.safeParse(result.command).success).toBe(true)
      }),
      { numRuns: 500 },
    )
  })
})
