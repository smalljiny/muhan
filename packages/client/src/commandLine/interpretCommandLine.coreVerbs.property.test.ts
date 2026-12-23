// 입력란 핵심 동사 해석 property(command-line-core-verbs) — 핵심 동사를 마지막 단어로 둔 임의 문장에서
// 던지지 않고, 만든 명령은 늘 클라이언트 명령 스키마를 통과한다. 이동(move) 문장은 로컬 거부 없이
// direction 1~32자의 world:move가 된다. 인자 있는 동사(공격·주문·배워/연마)의 거부 문구는
// CORE_VERB_LOCAL_REJECT 값 안에 있다. 인자 없는 동사(수련·도망·숨어/숨겨·잠력격발·소지품)는 거부가 없다 —
// passthrough가 될 숨어/숨겨 줄이 echo 상한을 넘을 때만 긴 줄 거부가 난다(alias-followups 스펙 §3.2).
import fc from 'fast-check'
import { CHAT_TEXT_MAX, clientCommandSchema } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { COMMAND_LINE_TOO_LONG_TEXT, interpretCommandLine } from './interpretCommandLine.js'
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
// G3 인자 없는 동사(global.c:261·292-293·305-306·317·389).
const NO_ARG_VERBS = verbsOf('train', 'flee', 'hide', 'up_dmg', 'inventory')
const HIDE_VERBS: ReadonlySet<string> = new Set(verbsOf('hide'))
const CORE_VERB_REJECT_MESSAGES: ReadonlySet<string> = new Set(
  Object.values(CORE_VERB_LOCAL_REJECT),
)

const WORD_PARTS = ['철수', '사과', 'abc', 'A', '0', '1', '2', '99', '100', '-1', '#', '-', '😀']

// 한글·ASCII·숫자·#·-·긴 문자열·이모지 단어 0~6개 뒤에 동사를 둔 문장과 그때 고른 동사.
// 문장을 다시 쪼개 동사를 얻으면 생성기의 연결 방식에 기대게 되므로 함께 넘긴다.
function sentenceOf(verbs: readonly string[]): fc.Arbitrary<readonly [line: string, verb: string]> {
  return fc
    .tuple(
      fc.array(
        fc.oneof(
          fc.constantFrom(...WORD_PARTS),
          // `!`로 시작하는 줄은 반복 passthrough라 첫 단어가 `!`로 시작하지 않게 한다.
          fc.string({ maxLength: 20 }).filter((word) => !word.startsWith('!')),
          fc.integer().map(String),
          fc.constant('가'.repeat(600)),
        ),
        { maxLength: 6 },
      ),
      fc.constantFrom(...verbs),
    )
    .map(
      ([parts, verb]) => [parts.length === 0 ? verb : `${parts.join(' ')} ${verb}`, verb] as const,
    )
}

describe('interpretCommandLine core verb properties', () => {
  it('move 문장은 던지지 않고 스키마를 통과하는 world:move가 되며 로컬 거부가 없다', () => {
    fc.assert(
      fc.property(sentenceOf(MOVE_VERBS), ([line]) => {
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
      fc.property(sentenceOf(ARG_VERBS), ([line]) => {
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

  it('수련·도망·숨어/숨겨·잠력격발·소지품 문장은 던지지 않고 거부는 긴 숨어/숨겨 줄뿐이며, 명령은 스키마를 통과한다', () => {
    fc.assert(
      fc.property(sentenceOf(NO_ARG_VERBS), ([line, verb]) => {
        const result = interpretCommandLine(line)
        if (result.kind === 'command') {
          expect(clientCommandSchema.safeParse(result.command).success).toBe(true)
          expect([
            'progress:train',
            'combat:flee',
            'world:hide',
            'combat:upDmg',
            'inventory:list',
          ]).toContain(result.command.type)
        } else {
          // 명령이 아닌 것은 인자 있는 숨어/숨겨(물건 숨기기 미이식, D8)뿐이고, 상한을 넘을 때만 거부다.
          expect(HIDE_VERBS.has(verb)).toBe(true)
          expect(result).toStrictEqual(
            line.length > CHAT_TEXT_MAX
              ? { kind: 'reject', message: COMMAND_LINE_TOO_LONG_TEXT }
              : { kind: 'passthrough' },
          )
        }
      }),
      { numRuns: 2000 },
    )
  })
})
