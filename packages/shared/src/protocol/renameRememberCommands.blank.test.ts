import { describe, it, expect } from 'vitest'
import { clientCommandSchema } from './commands.js'
import { itemRenameCommandSchema } from './renameRememberCommands.js'

/**
 * 공백만 있는 물건 이름(name-invisible-char-hardening 스펙 §3.6, D7) — 와이어는 빈 이름이나 공백 아닌
 * 글자가 있는 이름만 받는다. 빈 이름은 서버가 대상·명명 가능 판정 뒤 응답 없이 끝낸다.
 */

const frame = (name: string) => ({ type: 'item:rename', target: '검', name })

describe('item:rename 와이어 — 공백만 있는 이름', () => {
  it.each([
    ['공백 하나', ' '],
    ['폭 상한까지 채운 공백 79개', ' '.repeat(79)],
    ['전각 공백 U+3000', '\u3000'],
    ['줄바꿈 없는 공백 U+00A0', '\u00A0'],
    ['ASCII 공백과 전각 공백', ' \u3000 '],
    ['점자 빈칸 U+2800(이름 금지 문자)', '\u2800'],
  ])('%s → 거부', (_label, name) => {
    expect(itemRenameCommandSchema.safeParse(frame(name)).success).toBe(false)
    expect(clientCommandSchema.safeParse(frame(name)).success).toBe(false)
  })

  it.each([
    ['빈 이름', ''],
    ['끝 공백', '가 '],
    ['앞 공백', ' 가'],
    ['안쪽 전각 공백', '가\u3000나'],
    ['끝 글자만 보이는 폭 79 이름', `${' '.repeat(78)}a`],
  ])('%s → 원문 그대로 받는다', (_label, name) => {
    expect(itemRenameCommandSchema.parse(frame(name)).name).toBe(name)
  })
})
