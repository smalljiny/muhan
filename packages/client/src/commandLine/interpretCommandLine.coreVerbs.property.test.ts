// 입력란 핵심 동사 해석 property(command-line-core-verbs) — 핵심 동사를 마지막 단어로 둔 임의 문장에서
// 던지지 않고, 만든 명령은 늘 클라이언트 명령 스키마를 통과한다. 이동(move) 문장은 로컬 거부 없이
// direction 1~32자의 world:move가 된다. 인자 있는 동사(공격·주문·배워/연마)의 거부 문구는
// CORE_VERB_LOCAL_REJECT 값 안에 있다. 인자 없는 동사(수련·도망·잠력격발·소지품)는 늘 그 동사의 명령이다.
// 숨어/숨겨는 자기 은신·물건 숨기기·서수 거부 중 하나이고, 인자가 있으면 자기 은신이 아니다.
import fc from 'fast-check'
import { clientCommandSchema } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { interpretCommandLine } from './interpretCommandLine.js'
import { CORE_VERB_LOCAL_REJECT } from './interpretCoreVerbCommand.js'
import { ORACLE_VERB_TABLE } from './oracleVerbTable.js'

// ORACLE_VERB_TABLE에서 handler로 뽑은 고유 입력 — 표가 바뀌면 따라간다.
function verbsOf(...handlers: readonly string[]): string[] {
  return [
    ...new Set(
      ORACLE_VERB_TABLE.filter((entry) => handlers.includes(entry.handler)).map(
        (entry) => entry.verb,
      ),
    ),
  ]
}

// move 항목의 고유 입력 43개(global.c:204-248).
const MOVE_VERBS = verbsOf('move')
// G2 인자 있는 동사 변형(global.c:285-288·307-309).
const ARG_VERBS = verbsOf('attack', 'cast', 'study')
// G3 인자를 읽지 않는 동사(global.c:261·305-306·317·389)의 핸들러와 와이어 타입.
const NO_ARG_COMMAND_TYPES = [
  ['train', 'progress:train'],
  ['flee', 'combat:flee'],
  ['up_dmg', 'combat:upDmg'],
  ['inventory', 'inventory:list'],
] as const
// 숨어·숨겨(global.c:292-293).
const HIDE_VERBS = verbsOf('hide')
const CORE_VERB_REJECT_MESSAGES: ReadonlySet<string> = new Set(
  Object.values(CORE_VERB_LOCAL_REJECT),
)

const WORD_PARTS = ['철수', '사과', 'abc', 'A', '0', '1', '2', '99', '100', '-1', '#', '-', '😀']

// 한글·ASCII·숫자·#·-·긴 문자열·이모지 단어.
const wordArbitrary = fc.oneof(
  fc.constantFrom(...WORD_PARTS),
  // `!`로 시작하는 줄은 반복 passthrough라 첫 단어가 `!`로 시작하지 않게 한다.
  fc.string({ maxLength: 20 }).filter((word) => !word.startsWith('!')),
  fc.integer().map(String),
  fc.constant('가'.repeat(600)),
)

// 단어 0~6개 뒤에 동사를 둔 문장.
function sentenceOf(verbs: readonly string[]): fc.Arbitrary<string> {
  return fc
    .tuple(fc.array(wordArbitrary, { maxLength: 6 }), fc.constantFrom(...verbs))
    .map(([parts, verb]) => [...parts, verb].join(' '))
}

// 구분자(공백·#)도 숫자도 아닌 글자가 든 단어로 시작해 인자가 확실히 있는 문장. 인자 유무를 토크나이저로
// 판정하면 그 오류를 함께 놓치므로 생성기가 보장한다.
function sentenceWithArgOf(verbs: readonly string[]): fc.Arbitrary<string> {
  return fc
    .tuple(
      wordArbitrary.filter((word) => /[^ #0-9-]/.test(word)),
      sentenceOf(verbs),
    )
    .map(([first, rest]) => `${first} ${rest}`)
}

// 숨어/숨겨 줄의 결과 분류. 스키마를 통과하지 못한 명령과 다른 문구의 거부는 여기서 실패한다.
function hideOutcomeOf(line: string): string {
  const result = interpretCommandLine(line)
  if (result.kind === 'command') {
    expect(clientCommandSchema.safeParse(result.command).success).toBe(true)
    return result.command.type
  }
  expect(result).toStrictEqual({ kind: 'reject', message: '그런것은 여기 없어요.' })
  return 'reject'
}

describe('interpretCommandLine core verb properties', () => {
  it('move 문장은 던지지 않고 스키마를 통과하는 world:move가 되며 로컬 거부가 없다', () => {
    fc.assert(
      fc.property(sentenceOf(MOVE_VERBS), (line) => {
        const result = interpretCommandLine(line)
        expect(result.kind).toBe('command')
        if (result.kind !== 'command') return
        expect(clientCommandSchema.safeParse(result.command).success).toBe(true)
        expect(result.command.type).toBe('world:move')
        if (result.command.type !== 'world:move') return
        expect(result.command.direction.length).toBeGreaterThanOrEqual(1)
        expect(result.command.direction.length).toBeLessThanOrEqual(32)
      }),
      { numRuns: 2000 },
    )
  })

  it('공격·주문·배워/연마 문장은 던지지 않고, 명령은 스키마를 통과하며 거부 문구는 표 안에 있다', () => {
    fc.assert(
      fc.property(sentenceOf(ARG_VERBS), (line) => {
        const result = interpretCommandLine(line)
        expect(result.kind).not.toBe('passthrough')
        if (result.kind === 'command') {
          expect(clientCommandSchema.safeParse(result.command).success).toBe(true)
          expect(['combat:attack', 'progress:cast', 'progress:study']).toContain(
            result.command.type,
          )
        } else if (result.kind === 'reject') {
          expect(CORE_VERB_REJECT_MESSAGES.has(result.message)).toBe(true)
        }
      }),
      { numRuns: 2000 },
    )
  })

  it.each(NO_ARG_COMMAND_TYPES)('%s 동사 문장은 늘 %s 명령이다', (handler, type) => {
    expect(clientCommandSchema.safeParse({ type }).success).toBe(true)
    fc.assert(
      fc.property(sentenceOf(verbsOf(handler)), (line) => {
        expect(interpretCommandLine(line)).toStrictEqual({ kind: 'command', command: { type } })
      }),
      { numRuns: 500 },
    )
  })

  it('숨어/숨겨 문장은 스키마를 통과하는 자기 은신·물건 숨기기이거나 원본 문구의 거부다', () => {
    fc.assert(
      fc.property(sentenceOf(HIDE_VERBS), (line) => {
        expect(['world:hide', 'world:hideItem', 'reject']).toContain(hideOutcomeOf(line))
      }),
      { numRuns: 2000 },
    )
  })

  it('인자가 있는 숨어/숨겨 문장은 자기 은신이 되지 않는다', () => {
    fc.assert(
      fc.property(sentenceWithArgOf(HIDE_VERBS), (line) => {
        expect(['world:hideItem', 'reject']).toContain(hideOutcomeOf(line))
      }),
      { numRuns: 2000 },
    )
  })
})
