// 감정 입력란 해석(item-burn-appraise 스펙 §3.4·D12) — 오라클 info_obj(command3.c:958-1045)는 비교와 같은
// 대상 지목 규칙이다. 인자 없음은 직업 검사가 먼저라 빈 target으로 서버에 보내고, 서수 범위 밖만 로컬 거부한다.
// 생성 명령은 모두 shared clientCommandSchema를 통과해야 한다.
import fc from 'fast-check'
import { clientCommandSchema, type ClientCommand } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { APPRAISE_NOT_CARRIED } from './interpretInfoCommand.js'
import { interpretCommandLine } from './interpretCommandLine.js'

const LONG_NAME = 'ㄱ'.repeat(40)
const TRUNCATED = 'ㄱ'.repeat(32)

describe('APPRAISE_NOT_CARRIED — 원본 문구', () => {
  it('원본 리터럴과 같다', () => {
    // command3.c:985
    expect(APPRAISE_NOT_CARRIED).toBe('당신은 그런것을 갖고 있지 않습니다.')
  })
})

describe('interpretCommandLine — 감정', () => {
  it.each<[string, ClientCommand]>([
    // 인자 없음은 로컬 거부가 아니다 — 서버가 직업 검사 뒤 "무엇을 감정하실려구요?"(command3.c:976)를 낸다.
    ['감정', { type: 'info:query', action: 'appraise', target: '' }],
    ['칼 감정', { type: 'info:query', action: 'appraise', target: '칼' }],
    ['칼 2 감정', { type: 'info:query', action: 'appraise', target: '칼', ordinal: 2 }],
    ['칼 1 감정', { type: 'info:query', action: 'appraise', target: '칼' }],
    // 둘째 이후 인자는 버린다.
    ['칼 방패 감정', { type: 'info:query', action: 'appraise', target: '칼' }],
    ['칼 방패 0 감정', { type: 'info:query', action: 'appraise', target: '칼' }],
    // 원본에 전체 지목이 없어 `모두`도 이름으로 보낸다.
    ['모두 감정', { type: 'info:query', action: 'appraise', target: '모두' }],
    [`${LONG_NAME} 감정`, { type: 'info:query', action: 'appraise', target: TRUNCATED }],
  ])('%s', (line, expected) => {
    const result = interpretCommandLine(line)
    expect(result).toStrictEqual({ kind: 'command', command: expected })
    if (result.kind === 'command') {
      expect(clientCommandSchema.safeParse(result.command).success).toBe(true)
    }
  })

  it.each(['칼 0 감정', '칼 100 감정', '칼 -3 감정'])(
    '서수 범위 밖 %s → "당신은 그런것을 갖고 있지 않습니다."',
    (line) => {
      expect(interpretCommandLine(line)).toStrictEqual({
        kind: 'reject',
        message: '당신은 그런것을 갖고 있지 않습니다.',
      })
    },
  )

  it('`칼 감정`은 감정표현(action) 갈래로 가지 않는다', () => {
    const result = interpretCommandLine('칼 감정')
    expect(result.kind).toBe('command')
    if (result.kind === 'command') expect(result.command.type).toBe('info:query')
  })
})

const LINE_SEPARATORS = ['\u2028', '\u2029', '\n'] as const
const mixedName = fc
  .array(fc.oneof(fc.fullUnicodeString({ maxLength: 8 }), fc.constantFrom(...LINE_SEPARATORS)), {
    minLength: 1,
    maxLength: 6,
  })
  .map((parts) => parts.join(''))
const longName = fc
  .array(fc.constantFrom('가', '나', 'a', '😀'), { minLength: 30, maxLength: 40 })
  .map((chars) => chars.join(''))
const ordinalPart = fc.option(fc.integer({ min: -5, max: 105 }), { nil: undefined })
const arg = fc
  .tuple(fc.oneof(mixedName, longName, fc.constantFrom('모두', '모든칼')), ordinalPart)
  .map(([name, ordinal]) => (ordinal === undefined ? name : `${name} ${ordinal}`))
const appraiseLine = fc
  .array(arg, { minLength: 0, maxLength: 4 })
  .map((args) => [...args, '감정'].join(' '))
  // `!`로 시작하는 줄은 직전 명령 반복이라 해석 전에 passthrough다(진입점 규칙, 이 property 범위 밖).
  .filter((line) => !line.startsWith('!'))

describe('감정 입력란 property', () => {
  it('감정 줄은 로컬 거부 문구이거나 스키마를 통과하는 감정 조회다', () => {
    fc.assert(
      fc.property(appraiseLine, (line) => {
        const result = interpretCommandLine(line)
        if (result.kind === 'reject') {
          expect(result.message).toBe(APPRAISE_NOT_CARRIED)
          return
        }
        expect(result.kind).toBe('command')
        if (result.kind !== 'command') return
        expect(result.command).toMatchObject({ type: 'info:query', action: 'appraise' })
        expect(clientCommandSchema.safeParse(result.command).success).toBe(true)
      }),
      { numRuns: 500 },
    )
  })
})
