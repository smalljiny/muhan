// 교환 입력란 해석 property(item-trade-command 스펙 §3.6·D12) — `교환` 줄은 TRADE_LOCAL_REJECT 문구로
// 거부되거나, clientCommandSchema를 통과하는 item:trade 명령이 된다(서버 bad_payload를 부르는 형태가 없다).
// 임의 줄 property에 더해, 인자 수·서수를 아는 줄로 성공과 거부 갈래마다 반드시 닿게 한다.
import fc from 'fast-check'
import { clientCommandSchema } from 'shared/protocol'
import { describe, expect, it } from 'vitest'
import { interpretCommandLine } from './interpretCommandLine.js'
import { TRADE_LOCAL_REJECT } from './interpretTradeCommand.js'

const FIXED_REJECTS: ReadonlySet<string> = new Set(Object.values(TRADE_LOCAL_REJECT))
const LINE_SEPARATORS = ['\u2028', '\u2029', '\n'] as const
const RUNS = { numRuns: 500 }

// 이름 조각 — 임의 유니코드와 줄 구분자를 섞는다. 공백·숫자·`#`도 나올 수 있다.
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

const word = fc.oneof(mixedName, longName, fc.constantFrom('모두', '모든사과', '100냥', '#', '  '))
const ordinalPart = fc.option(fc.integer({ min: -5, max: 105 }), { nil: undefined })

function toArgText(name: string, ordinal: number | undefined): string {
  return ordinal === undefined ? name : `${name} ${ordinal}`
}

// `!`로 시작하는 줄은 직전 명령 반복이라 해석 전에 passthrough다(진입점 규칙, 이 property 범위 밖).
const isNotRepeat = (text: string): boolean => !text.startsWith('!')

const tradeLine = fc
  .array(
    fc.tuple(word, ordinalPart).map(([name, ordinal]) => toArgText(name, ordinal)),
    { minLength: 0, maxLength: 4 },
  )
  .map((args) => [...args, '교환'].join(' '))
  .filter(isNotRepeat)

// 토크나이저가 인자 하나로 읽는 이름 — 구분자(공백·`#`)가 없고 숫자 조각이 아니다.
const singleName = fc
  .oneof(mixedName, longName)
  .filter((name) => !/[ #]/.test(name) && !/^-?[0-9]*$/.test(name) && isNotRepeat(name))
const validOrdinal = fc.option(fc.integer({ min: 1, max: 99 }), { nil: undefined })
const invalidOrdinal = fc.oneof(fc.integer({ min: -5, max: 0 }), fc.integer({ min: 100 }))

const wireOrdinal = (ordinal: number | undefined): number | undefined =>
  ordinal === 1 ? undefined : ordinal

describe('interpretTradeCommand property', () => {
  it('임의 교환 줄은 고정 문구 거부이거나 스키마를 통과하는 item:trade다', () => {
    fc.assert(
      fc.property(tradeLine, (line) => {
        const result = interpretCommandLine(line)
        if (result.kind === 'reject') {
          expect(FIXED_REJECTS.has(result.message)).toBe(true)
          return
        }
        expect(result.kind).toBe('command')
        if (result.kind !== 'command') return
        expect(result.command.type).toBe('item:trade')
        expect(clientCommandSchema.safeParse(result.command).success).toBe(true)
      }),
      RUNS,
    )
  })

  it('두 인자와 유효 서수면 늘 스키마를 통과하는 item:trade다', () => {
    fc.assert(
      fc.property(
        singleName,
        validOrdinal,
        singleName,
        validOrdinal,
        (item, ordinal, trader, traderOrdinal) => {
          const line = `${toArgText(item, ordinal)} ${toArgText(trader, traderOrdinal)} 교환`
          const result = interpretCommandLine(line)
          expect(result.kind).toBe('command')
          if (result.kind !== 'command') return
          const { command } = result
          expect(command.type).toBe('item:trade')
          if (command.type !== 'item:trade') return
          expect(command.ordinal).toBe(wireOrdinal(ordinal))
          expect(command.traderOrdinal).toBe(wireOrdinal(traderOrdinal))
          expect(clientCommandSchema.safeParse(command).success).toBe(true)
        },
      ),
      RUNS,
    )
  })

  it('인자 부족·서수 범위 밖이면 갈래마다 정해진 문구로 거부한다(몬스터 먼저)', () => {
    const { usage, notHere, notCarried } = TRADE_LOCAL_REJECT
    const rejected = fc.oneof(
      fc
        .tuple(singleName, ordinalPart)
        .map(([item, ordinal]) => ({ args: toArgText(item, ordinal), message: usage })),
      fc
        .tuple(singleName, ordinalPart, singleName, invalidOrdinal)
        .map(([item, ordinal, trader, bad]) => ({
          args: `${toArgText(item, ordinal)} ${trader} ${bad}`,
          message: notHere,
        })),
      fc
        .tuple(singleName, invalidOrdinal, singleName, validOrdinal)
        .map(([item, bad, trader, ordinal]) => ({
          args: `${item} ${bad} ${toArgText(trader, ordinal)}`,
          message: notCarried,
        })),
    )
    fc.assert(
      fc.property(rejected, ({ args, message }) => {
        expect(interpretCommandLine(`${args} 교환`)).toStrictEqual({ kind: 'reject', message })
      }),
      RUNS,
    )
  })
})
