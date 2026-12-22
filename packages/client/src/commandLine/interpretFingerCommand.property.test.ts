// 사용자정보 입력란 해석 property(user-finger-lookup 스펙 §3.7, D17) — `… 사용자정보` 줄은 무엇이 와도
// passthrough가 아니고, 원문 거부이거나 clientCommandSchema를 통과하는 finger:lookup이다(bad_payload 없음).
import fc from 'fast-check'
import { clientCommandSchema, FINGER_TEXT } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { interpretCommandLine } from './interpretCommandLine.js'

const NUM_RUNS = 500

const unit = fc.constantFrom(
  ...['가', '힣', 'a', 'Z', '3', '#', '-', '😀'],
  // 이름 금지 문자·제어문자·짝 없는 서로게이트.
  ...[
    '\t',
    '\u0007',
    '\u200b',
    '\u200d',
    '\u2800',
    '\u3000',
    '\uD83D',
    '\uDE00',
    '\uDB40',
    '\uDC41',
  ],
)
// size를 주지 않으면 짧은 값만 나와 40자 경계에 닿지 않는다.
const head = fc.oneof(
  fc.string({ unit, maxLength: 80, size: 'max' }),
  fc.string({ unit: fc.constantFrom('가', 'a', ' '), maxLength: 80, size: 'max' }),
  fc.string({ unit: fc.constantFrom('가', '\u200b'), minLength: 30, maxLength: 60, size: 'max' }),
  fc.string({ unit: 'binary', maxLength: 80, size: 'max' }),
)

// `!`로 시작하는 줄은 직전 명령 반복이라 사용자정보 해석에 오지 않는다.
const fingerLine = head.map((text) => `${text} 사용자정보`).filter((line) => !line.startsWith('!'))

describe('interpretFingerCommand property', () => {
  it('사용자정보 줄은 원문 거부이거나 스키마를 통과하는 finger:lookup이다', () => {
    let sent = 0
    let rejected = 0
    fc.assert(
      fc.property(fingerLine, (line) => {
        const result = interpretCommandLine(line)
        if (result.kind === 'reject') {
          expect(result.message).toBe(FINGER_TEXT.noSuchUser)
          rejected++
          return
        }
        if (result.kind !== 'command' || result.command.type !== 'finger:lookup') {
          throw new Error(`finger:lookup이 아니다: ${JSON.stringify(result)}`)
        }
        expect(clientCommandSchema.safeParse(result.command).success).toBe(true)
        if (result.command.name !== '') sent++
      }),
      { numRuns: NUM_RUNS },
    )
    // 생성기가 두 갈래를 실제로 지나는지 확인한다.
    expect(sent).toBeGreaterThan(NUM_RUNS / 10)
    expect(rejected).toBeGreaterThan(NUM_RUNS / 50)
  })
})
