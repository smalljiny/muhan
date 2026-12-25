// 줘 입력란 해석 property(item-give-command 스펙 §3.8) — 임의 인자 + `줘` 줄은 GIVE_LOCAL_REJECT 문구로
// 거부되거나, clientCommandSchema를 통과하는 item:give·item:giveGold 명령이 된다(서버 bad_payload를 부르는
// 형태가 없다).
import fc from 'fast-check'
import { clientCommandSchema } from 'shared/protocol'
import { describe, expect, it } from 'vitest'
import { interpretCommandLine } from './interpretCommandLine.js'
import { GIVE_LOCAL_REJECT } from './interpretGiveCommand.js'

const FIXED_REJECTS: ReadonlySet<string> = new Set(Object.values(GIVE_LOCAL_REJECT))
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

// 냥 금액 형식 — 0·음수·안전 정수 경계·초과와 숫자 없는 앞부분을 섞는다.
const moneyWord = fc
  .oneof(
    fc.bigInt({ min: -10n, max: 2n ** 60n }).map(String),
    fc.constantFrom('', '냥', 'abc', '+7', ' 5', String(Number.MAX_SAFE_INTEGER)),
  )
  .map((prefix) => `${prefix}냥`)

const word = fc.oneof(mixedName, longName, moneyWord, fc.constantFrom('모두', '모든사과', '냥'))
const ordinalPart = fc.option(fc.integer({ min: -5, max: 105 }), { nil: undefined })
const arg = fc
  .tuple(word, ordinalPart)
  .map(([name, ordinal]) => (ordinal === undefined ? name : `${name} ${ordinal}`))

const giveLine = fc
  .array(arg, { minLength: 0, maxLength: 4 })
  .map((args) => [...args, '줘'].join(' '))
  // `!`로 시작하는 줄은 직전 명령 반복이라 해석 전에 passthrough다(진입점 규칙, 이 property 범위 밖).
  .filter((line) => !line.startsWith('!'))

describe('interpretGiveCommand property', () => {
  it('줘 줄은 GIVE_LOCAL_REJECT 문구이거나 스키마를 통과하는 줘 명령이다', () => {
    fc.assert(
      fc.property(giveLine, (line) => {
        const result = interpretCommandLine(line)
        if (result.kind === 'reject') {
          expect(FIXED_REJECTS.has(result.message)).toBe(true)
          return
        }
        expect(result.kind).toBe('command')
        if (result.kind !== 'command') return
        expect(['item:give', 'item:giveGold']).toContain(result.command.type)
        expect(clientCommandSchema.safeParse(result.command).success).toBe(true)
      }),
      { numRuns: 500 },
    )
  })
})
