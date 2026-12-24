// composer 직업전환 갈래 property(class-change-command 스펙 §3.6·D17) — progress:classChangeComposing 뒤
// 임의 확인 줄 하나에서, 줄이 '예'로 시작하면 send progress:classChange 하나, 아니면 notice 하나를 내고
// 둘 다 idle·consumed true로 끝난다. send의 명령은 clientCommandSchema를 통과한다(bad_payload 없음).
import fc from 'fast-check'
import { clientCommandSchema } from 'shared/protocol'
import { describe, expect, it } from 'vitest'
import { feedLine, startComposer } from './composer.js'
import type { ComposerState } from './composerState.js'

// 판정 경계(앞 공백, 빈 줄, 예 접두)를 섞은 임의 줄.
const confirmLine = fc.oneof(
  fc.string(),
  fc.fullUnicodeString(),
  fc.constantFrom('예', '예스', ' 예', '', '아니오', '네', '\u3000예'),
  fc.string().map((rest) => `예${rest}`),
)

const IDLE: ComposerState = { kind: 'idle' }

describe('직업전환 확인 줄 property', () => {
  it('예로 시작하면 send 하나, 아니면 notice 하나를 내고 idle로 끝난다', () => {
    fc.assert(
      fc.property(confirmLine, (line) => {
        const state = startComposer(IDLE, { type: 'progress:classChangeComposing' })
        const step = feedLine(state, line)
        expect(step.state).toEqual(IDLE)
        expect(step.consumed).toBe(true)
        expect(step.effects).toHaveLength(1)
        const [effect] = step.effects
        if (line.startsWith('예')) {
          expect(effect).toEqual({ kind: 'send', command: { type: 'progress:classChange' } })
          if (effect?.kind === 'send') {
            expect(clientCommandSchema.safeParse(effect.command).success).toBe(true)
          }
        } else {
          expect(effect?.kind).toBe('notice')
        }
      }),
    )
  })
})
