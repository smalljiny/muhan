// 입력란 도움말·환영 property(help-welcome-commands 스펙 §3.5) — 임의 인자 뒤에 도움말·환영을 붙인 줄은
// passthrough·거부로 새지 않고, 와이어 스키마를 통과하는 help·welcome 명령이 된다.
import fc from 'fast-check'
import { clientCommandSchema } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { interpretCommandLine } from './interpretCommandLine.js'

// 임의 단어 — 공백·`#`이 없고 `!`로 시작하지 않는다(`!`는 직전 명령 반복, 범위 밖).
const word = fc
  .fullUnicodeString({ minLength: 1, maxLength: 40 })
  .filter((w) => !/[\s#]/u.test(w) && !w.startsWith('!'))

// 단어 하나에 서수(1..99)를 붙이거나 붙이지 않는다.
const arg = fc
  .tuple(word, fc.option(fc.integer({ min: 1, max: 99 }), { nil: undefined }))
  .map(([w, ordinal]) => (ordinal === undefined ? w : `${w} ${ordinal}`))

const head = fc.array(arg, { minLength: 0, maxLength: 3 }).map((parts) => parts.join(' '))

function lineOf(prefix: string, verb: string): string {
  return prefix === '' ? verb : `${prefix} ${verb}`
}

describe('interpretCommandLine — 도움말·환영 property', () => {
  it.each([
    ['도움말', 'help'],
    ['환영', 'welcome'],
  ] as const)('임의 인자 + %s → 스키마를 통과하는 %s 명령', (verb, action) => {
    fc.assert(
      fc.property(head, (prefix) => {
        const result = interpretCommandLine(lineOf(prefix, verb))
        expect(result.kind).toBe('command')
        if (result.kind !== 'command') return
        expect(clientCommandSchema.safeParse(result.command).success).toBe(true)
        expect(result.command).toMatchObject({ type: 'info:query', action })
      }),
      { numRuns: 300 },
    )
  })
})
