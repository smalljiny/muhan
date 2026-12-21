// 검색·찾아·추적 입력란 해석 property(search-track-skills 스펙 §3.8·§3.10) — 세 동사 앞에 임의 인자를 붙인
// 줄은 passthrough가 아니고 늘 clientCommandSchema를 통과하는 인자 없는 명령이 된다(bad_payload 없음).
import fc from 'fast-check'
import { clientCommandSchema, type ClientCommand } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { interpretCommandLine } from './interpretCommandLine.js'

const EXPECTED_TYPE: Readonly<Record<'검색' | '찾아' | '추적', ClientCommand['type']>> = {
  검색: 'world:search',
  찾아: 'world:search',
  추적: 'world:track',
}

const LINE_SEPARATORS = ['\u2028', '\u2029', '\n'] as const

// 인자 조각 — 임의 유니코드와 줄 구분자를 섞는다.
const arg = fc
  .array(fc.oneof(fc.fullUnicodeString({ maxLength: 8 }), fc.constantFrom(...LINE_SEPARATORS)), {
    minLength: 1,
    maxLength: 4,
  })
  .map((parts) => parts.join(''))

const searchTrackLine = fc
  .tuple(
    fc.array(arg, { minLength: 0, maxLength: 4 }),
    fc.constantFrom<keyof typeof EXPECTED_TYPE>('검색', '찾아', '추적'),
  )
  .map(([args, verb]) => ({ verb, line: [...args, verb].join(' ') }))
  // `!`로 시작하는 줄은 직전 명령 반복이라 해석 전에 passthrough다(진입점 규칙, 이 property 범위 밖).
  .filter(({ line }) => !line.startsWith('!'))

describe('interpretSearchTrackCommand property', () => {
  it('세 동사 줄은 인자와 무관하게 스키마를 통과하는 검색·추적 명령이다', () => {
    fc.assert(
      fc.property(searchTrackLine, ({ verb, line }) => {
        const result = interpretCommandLine(line)
        expect(result.kind).toBe('command')
        if (result.kind !== 'command') return
        expect(result.command).toEqual({ type: EXPECTED_TYPE[verb] })
        expect(clientCommandSchema.safeParse(result.command).success).toBe(true)
      }),
      { numRuns: 500 },
    )
  })
})
