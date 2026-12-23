// 해석하지 못한 긴 줄의 로컬 거부(alias-followups 스펙 §3.2) — debug:echo의 text 상한을 넘는 줄을 그대로 두면
// 송신 검증에서 막혀 사용자가 아무것도 보지 못한다.
import { clientCommandSchema } from 'shared/protocol'
import { describe, expect, it } from 'vitest'
import { interpretCommandLine } from './interpretCommandLine.js'

const LINE_MAX = 512
const TOO_LONG = { kind: 'reject', message: '명령이 너무 깁니다.' }

/** passthrough를 돌려주는 갈래마다 길이가 정확히 length인 줄을 만든다. */
const PASSTHROUGH_LINES: readonly (readonly [string, (length: number) => string])[] = [
  ['`!` 줄', (length) => '!'.padEnd(length, '가')],
  ['핸들러 없는 동사', (length) => 'x'.repeat(length)],
  ['핸들러가 passthrough를 돌려주는 줄', (length) => ' 숨겨'.padStart(length, '가')],
  // App은 trim하지 않은 원문을 보내므로 공백도 길이에 든다.
  ['뒤 공백으로 길어진 줄', (length) => '!'.padEnd(length, ' ')],
]

describe('interpretCommandLine — 긴 줄', () => {
  it.each(PASSTHROUGH_LINES)('%s — 512자까지 passthrough, 513자부터 거부다', (_label, lineOf) => {
    const longest = lineOf(LINE_MAX)
    expect(longest).toHaveLength(LINE_MAX)
    expect(interpretCommandLine(longest)).toStrictEqual({ kind: 'passthrough' })
    expect(clientCommandSchema.safeParse({ type: 'debug:echo', text: longest }).success).toBe(true)

    expect(interpretCommandLine(lineOf(LINE_MAX + 1))).toStrictEqual(TOO_LONG)
  })

  it('명령으로 풀리는 줄은 원문이 길어도 거부하지 않는다', () => {
    expect(interpretCommandLine(`사과${' '.repeat(600)}버려`)).toStrictEqual({
      kind: 'command',
      command: { type: 'item:drop', target: '사과' },
    })
  })

  it('긴 줄도 해석기의 거부 문구가 먼저다', () => {
    expect(interpretCommandLine(`${' '.repeat(600)}버려`)).toStrictEqual({
      kind: 'reject',
      message: '무엇을 버리실려구요?',
    })
  })
})
