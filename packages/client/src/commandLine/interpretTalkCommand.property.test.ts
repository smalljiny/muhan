// 대화 입력란 해석 property(monster-keyword-talk 스펙 §3.8·D16) — `대화` 줄은 TALK_LOCAL_REJECT 문구로
// 거부되거나, clientCommandSchema를 통과하는 talk:ask 명령이 된다(서버 bad_payload를 부르는 형태가 없다).
// 임의 줄 property에 더해, 인자 수·서수를 아는 줄로 키워드 갈래에 반드시 닿게 한다.
import fc from 'fast-check'
import { clientCommandSchema, stripForbiddenChatChars } from 'shared/protocol'
import { describe, expect, it } from 'vitest'
import { interpretCommandLine } from './interpretCommandLine.js'
import { TALK_LOCAL_REJECT } from './interpretTalkCommand.js'

const FIXED_REJECTS: ReadonlySet<string> = new Set(Object.values(TALK_LOCAL_REJECT))
// 키워드 금지 문자 대표 — 제어 문자, 줄 구분자, 양방향 서식, 폭 0·한글 채움 문자.
const FORBIDDEN = ['\u001B', '\u0008', '\n', '\u009B', '\u2028', '\u202E', '\u200B', '\u3164']
const RUNS = { numRuns: 500 }

// 이름 조각 — 임의 유니코드와 금지 문자, 짝 없는 서로게이트를 섞는다. 공백·숫자·`#`도 나올 수 있다.
const mixedName = fc
  .array(
    fc.oneof(
      fc.fullUnicodeString({ maxLength: 8 }),
      fc.constantFrom(...FORBIDDEN, '\uD83D', '\uDE00'),
    ),
    { minLength: 1, maxLength: 6 },
  )
  .map((parts) => parts.join(''))

// 길이 30~40 이름 — 32자 절단 경계와 서로게이트 쌍 절단을 밟는다.
const longName = fc
  .array(fc.constantFrom('가', 'a', '😀', '\u200B'), { minLength: 30, maxLength: 40 })
  .map((chars) => chars.join(''))

const forbiddenOnly = fc
  .array(fc.constantFrom(...FORBIDDEN), { minLength: 1, maxLength: 5 })
  .map((chars) => chars.join(''))

const word = fc.oneof(mixedName, longName, forbiddenOnly, fc.constantFrom('모두', '#', '  '))
const ordinalPart = fc.option(fc.integer({ min: -5, max: 105 }), { nil: undefined })

function toArgText(name: string, ordinal: number | undefined): string {
  return ordinal === undefined ? name : `${name} ${ordinal}`
}

// `!`로 시작하는 줄은 직전 명령 반복이라 해석 전에 passthrough다(진입점 규칙, 이 property 범위 밖).
const isNotRepeat = (text: string): boolean => !text.startsWith('!')

const talkLine = fc
  .array(
    fc.tuple(word, ordinalPart).map(([name, ordinal]) => toArgText(name, ordinal)),
    { minLength: 0, maxLength: 4 },
  )
  .map((args) => [...args, '대화'].join(' '))
  .filter(isNotRepeat)

// 토크나이저가 인자 하나로 읽는 이름 — 구분자(공백·`#`)가 없고 숫자 조각이 아니다.
const singleName = fc
  .oneof(mixedName, longName, forbiddenOnly)
  .filter((name) => !/[ #]/.test(name) && !/^-?[0-9]*$/.test(name) && isNotRepeat(name))
const validOrdinal = fc.option(fc.integer({ min: 1, max: 99 }), { nil: undefined })
const invalidOrdinal = fc.oneof(fc.integer({ min: -5, max: 0 }), fc.integer({ min: 100 }))

describe('interpretTalkCommand property', () => {
  it('임의 대화 줄은 고정 문구 거부이거나 스키마를 통과하는 talk:ask다', () => {
    fc.assert(
      fc.property(talkLine, (line) => {
        const result = interpretCommandLine(line)
        if (result.kind === 'reject') {
          expect(FIXED_REJECTS.has(result.message)).toBe(true)
          return
        }
        expect(result.kind).toBe('command')
        if (result.kind !== 'command') return
        expect(result.command.type).toBe('talk:ask')
        expect(clientCommandSchema.safeParse(result.command).success).toBe(true)
      }),
      RUNS,
    )
  })

  it('유효 서수와 둘째 인자면 늘 talk:ask이고, 지운 뒤 글자가 남을 때만 keyword를 싣는다', () => {
    fc.assert(
      fc.property(
        singleName,
        validOrdinal,
        singleName,
        ordinalPart,
        (creature, ordinal, asked, askedOrdinal) => {
          const line = `${toArgText(creature, ordinal)} ${toArgText(asked, askedOrdinal)} 대화`
          const result = interpretCommandLine(line)
          expect(result.kind).toBe('command')
          if (result.kind !== 'command') return
          const { command } = result
          expect(command.type).toBe('talk:ask')
          if (command.type !== 'talk:ask') return
          expect(command.ordinal).toBe(ordinal === 1 ? undefined : ordinal)
          expect('keyword' in command).toBe(stripForbiddenChatChars(asked) !== '')
          expect(clientCommandSchema.safeParse(command).success).toBe(true)
        },
      ),
      RUNS,
    )
  })

  it('몬스터 서수가 범위 밖이면 키워드와 무관하게 notHere로 거부한다', () => {
    fc.assert(
      fc.property(singleName, invalidOrdinal, singleName, (creature, bad, asked) => {
        expect(interpretCommandLine(`${creature} ${bad} ${asked} 대화`)).toStrictEqual({
          kind: 'reject',
          message: TALK_LOCAL_REJECT.notHere,
        })
      }),
      RUNS,
    )
  })
})
