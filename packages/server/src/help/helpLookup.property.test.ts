import { describe, it, expect, vi } from 'vitest'
import fc from 'fast-check'
import { SPELL_CATALOG, serverEventSchema } from 'shared'
import { HELP_COMMAND_NO } from 'shared/protocol'
import { runHelp } from '../ws/handlers/infoHelp.js'
import { HELP_MESSAGES } from './helpLookup.js'

/**
 * 도움말 판정 property (스펙 §3.4·security.md).
 *
 * 임의 주제(32자 이하 문자열 ∪ 주술·동사 이름 표본)와 임의 handler(프로토타입 키 포함)에 대해 `runHelp`가
 * throw하지 않고, 응답이 와이어 스키마를 통과하며, `info:result` 또는 `HELP_MESSAGES` 원문 거부뿐이다.
 */

const NAME_SAMPLES = [
  '',
  '주술',
  '정책',
  '말',
  '수련',
  '수',
  '?',
  '도움말',
  '*도움말',
  ...SPELL_CATALOG.map((spell) => spell.koreanName),
]

const topicArb = fc.oneof(fc.string({ maxLength: 32 }), fc.constantFrom(...NAME_SAMPLES))

const handlerArb = fc.oneof(
  fc.constantFrom(null, '__proto__', 'constructor', 'toString', 'say', 'help', 'special'),
  fc.constantFrom(...Object.keys(HELP_COMMAND_NO)),
  fc.string({ minLength: 1, maxLength: 32 }),
)

const ALLOWED_MESSAGES: readonly string[] = Object.values(HELP_MESSAGES)

describe('runHelp property', () => {
  it('임의 주제·handler에도 계약 안의 응답 1건이고 throw하지 않는다', () => {
    const deps = { logger: { error: vi.fn() } }
    fc.assert(
      fc.property(
        topicArb,
        handlerArb,
        fc.option(fc.string({ maxLength: 8 }), { nil: undefined }),
        (topic, handler, id) => {
          const command = { type: 'info:query', action: 'help', topic, handler, id } as const
          const event = runHelp(deps, command)

          expect(serverEventSchema.safeParse(event).success).toBe(true)
          if (event.type === 'info:result') {
            expect(event.action).toBe('help')
            return
          }
          if (event.type !== 'error') throw new Error(`예상 밖 응답 ${event.type}`)
          expect(event.code).toBe('rule_rejected')
          expect(event.correlationId).toBe(id)
          expect(ALLOWED_MESSAGES).toContain(event.message)
        },
      ),
    )
    expect(deps.logger.error).not.toHaveBeenCalled()
  })
})
