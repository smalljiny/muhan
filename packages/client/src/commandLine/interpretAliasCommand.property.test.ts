// 줄·줄임말 입력 해석 property(command-aliases 계획 OQ8) — 임의 단어 줄에서 만든 명령은 늘 클라이언트
// 명령 스키마를 통과하고(정상 입력에서 bad_payload 없음), 로컬 거부는 원문 네 문구 중 하나다.
import fc from 'fast-check'
import { clientCommandSchema } from 'shared/protocol'
import { describe, expect, it } from 'vitest'
import { interpretCommandLine } from './interpretCommandLine.js'

// 원문 문구(alias.c:191·197·201·213) — 리터럴로 둔다.
const ALIAS_REJECT_MESSAGES: ReadonlySet<string> = new Set([
  '그 이름으로 설정된 줄임말이 없습니다.',
  '그 코드로는 줄임말로 설정할 수 없습니다.',
  '줄임말의 길이가 너무 깁니다.',
  '줄임말의 전체적 길이가 너무 깁니다.',
])

// 한글·ASCII 대소문자·숫자·`#`·`$`·`;`·공백·`~`·`!`·폭 0 공백·제어문자·탭·전각 공백.
const WORD_CHARS = [
  '가',
  '숫',
  '자',
  'a',
  'Z',
  '1',
  '0',
  '#',
  '$',
  ';',
  ' ',
  '~',
  '!',
  '\u200B',
  '\u0007',
  '\t',
  '\u3000',
]

const word = fc
  .array(fc.constantFrom(...WORD_CHARS), { minLength: 1, maxLength: 20 })
  .map((chars) => chars.join(''))

const aliasLine = fc
  .array(word, { minLength: 0, maxLength: 6 })
  .map((words) => [...words, '줄'].join(' '))

describe('interpretAliasCommand property', () => {
  it('명령 결과는 스키마를 통과하고 거부는 원문 네 문구 중 하나다', () => {
    fc.assert(
      fc.property(aliasLine, (line) => {
        const result = interpretCommandLine(line)
        // 끝이 ` 줄`이라 말하기가 아니므로 `!` 반복 줄(범위 밖 passthrough)이 아니면 늘 줄임말 해석을 거친다.
        if (!line.startsWith('!')) expect(result.kind).not.toBe('passthrough')
        if (result.kind === 'command') {
          expect(clientCommandSchema.safeParse(result.command).success).toBe(true)
          expect(result.command.type.startsWith('alias:')).toBe(true)
          if (result.command.type === 'alias:define') {
            expect(result.command.body.length).toBeGreaterThanOrEqual(1)
            // 본문은 동사 앞 원문의 꼬리이고 이름 경계 뒤에서 시작하므로 그 원문 전체일 수 없다.
            const trimmed = line.trim()
            const head = trimmed.slice(0, trimmed.lastIndexOf(' ')).trim()
            expect(head.endsWith(result.command.body)).toBe(true)
            expect(head.length).toBeGreaterThan(result.command.body.length)
          }
        } else if (result.kind === 'reject') {
          expect(ALIAS_REJECT_MESSAGES.has(result.message)).toBe(true)
        }
      }),
      { numRuns: 500 },
    )
  })
})
