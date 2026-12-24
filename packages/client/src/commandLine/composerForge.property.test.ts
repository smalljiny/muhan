// composer 대장간 갈래 property(smithy-forge-commands 스펙 §3.4·§3.8) — forge:composing 뒤 임의 줄 수열에서
// send effect는 많아야 하나이고 마지막 effect이며, 그 명령은 clientCommandSchema를 통과한다(bad_payload 없음).
import fc from 'fast-check'
import {
  clientCommandSchema,
  forgeNameProblem,
  legacyByteWidth,
  stripForbiddenChatChars,
} from 'shared/protocol'
import { describe, expect, it } from 'vitest'
import { feedLine, startComposer } from './composer.js'
import type { ComposerEffect, ComposerState } from './composerState.js'

// 메뉴 번호처럼 보이는 줄 — 첫 글자 판정 경계(`2번`, ` 2`)를 섞는다.
const choiceLine = fc.oneof(
  fc.integer({ min: 0, max: 9 }).map(String),
  fc.constantFrom('2번', ' 2', '', '예', '예스', '아니오', ' 예'),
)

// 이름 후보 — 금지 문자·괄호·긴 줄·앞뒤 공백을 섞는다.
const nameLine = fc
  .array(
    fc.oneof(
      fc.constantFrom(
        '가',
        '검',
        'a',
        'Z',
        ' ',
        '(',
        ')',
        '\u200B',
        '\u200E',
        '\u0007',
        '\u3164',
        '😀',
      ),
      fc.fullUnicode(),
    ),
    { maxLength: 30 },
  )
  .map((chars) => chars.join(''))

// 유효 이름 — 괄호 없는 ASCII 출력 문자와 한글 음절로 폭 3~20을 만든다(유효 경로가 실제로 걸리게).
const validNameLine = fc
  .array(
    fc.oneof(
      fc.integer({ min: 0x20, max: 0x7e }).map((code) => String.fromCharCode(code)),
      fc.integer({ min: 0xac00, max: 0xd7a3 }).map((code) => String.fromCharCode(code)),
    ),
    { minLength: 2, maxLength: 20 },
  )
  .map((chars) => chars.join('').replace(/[()]/g, 'x'))
  .filter((name) => legacyByteWidth(name) >= 3 && legacyByteWidth(name) <= 20)

const anyLine = fc.oneof(choiceLine, nameLine, fc.string({ maxLength: 40 }))

describe('composer 대장간 갈래 property', () => {
  it('임의 줄 수열에서 send는 많아야 하나, 마지막 effect이며 스키마를 통과한다', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('forge' as const, 'newforge' as const),
        fc.boolean(),
        fc.array(anyLine, { maxLength: 20 }),
        (variant, classBarred, lines) => {
          let state: ComposerState = startComposer(
            { kind: 'idle' },
            { type: 'forge:composing', variant, classBarred },
          )
          expect(state.kind).toBe('forge')
          const effects: ComposerEffect[] = []
          for (const line of lines) {
            if (state.kind === 'idle') break
            const step = feedLine(state, line)
            expect(step.consumed).toBe(true)
            effects.push(...step.effects)
            state = step.state
          }
          const sends = effects.filter((effect) => effect.kind === 'send')
          expect(sends.length).toBeLessThanOrEqual(1)
          const [sent] = sends
          if (sent !== undefined) {
            expect(effects.at(-1)).toBe(sent)
            expect(state).toEqual({ kind: 'idle' })
            expect(clientCommandSchema.safeParse(sent.command).success).toBe(true)
            expect(sent.command).toMatchObject({ type: 'forge:make', variant })
          }
        },
      ),
    )
  })

  it('메뉴가 유효하면 이름 판정이 통과할 때만 forge:make 하나를 보낸다', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('forge' as const, 'newforge' as const),
        fc.integer({ min: 1, max: 5 }),
        fc.integer({ min: 1, max: 2 }),
        fc.integer({ min: 1, max: 5 }),
        fc.oneof(validNameLine, nameLine),
        (variant, kind, material, temper, rawName) => {
          let state: ComposerState = startComposer(
            { kind: 'idle' },
            { type: 'forge:composing', variant, classBarred: true },
          )
          expect(state.kind).toBe('forge')
          const effects: ComposerEffect[] = []
          for (const line of [String(kind), String(material), String(temper), rawName, '예']) {
            const step = feedLine(state, line)
            effects.push(...step.effects)
            state = step.state
          }
          const name = stripForbiddenChatChars(rawName)
          const sends = effects.filter((effect) => effect.kind === 'send')
          // 이름이 재질문되면 '예'도 이름 단계에서 짧은 이름으로 재질문된다 — send가 없다.
          expect(sends.length).toBe(forgeNameProblem(name) === null ? 1 : 0)
          const [sent] = sends
          if (sent !== undefined) {
            expect(sent.command).toEqual({
              type: 'forge:make',
              variant,
              kind,
              material,
              temper,
              name,
            })
            expect(clientCommandSchema.safeParse(sent.command).success).toBe(true)
          }
        },
      ),
    )
  })
})
