import { describe, expect, it } from 'vitest'

import { describeEvent } from './describeEvent'

// describeEvent의 설정 목록·해제 문구 테스트(#198). 원본 문구: command5.c clear()의 해제 문장.

describe('describeEvent character options', () => {
  it('returns null for character:options, which the log draws as a table or a changed row', () => {
    expect(
      describeEvent({
        type: 'character:options',
        wimpy: 30,
        familyRecall: false,
        tells: true,
        broadcast: true,
        cheer: true,
      }),
    ).toBeNull()
  })

  it('renders character:optionCleared with the oracle sentence', () => {
    expect(describeEvent({ type: 'character:optionCleared', option: 'wimpy' })).toBe(
      '도망수치 설정이 해제되었습니다.',
    )
  })

  it.each([
    ['familyRecall', '광장으로 귀환합니다.'],
    ['manualAttack', '이제부터 자동으로 공격합니다.'],
  ] as const)('renders character:optionCleared{%s} with the oracle sentence', (option, text) => {
    expect(describeEvent({ type: 'character:optionCleared', option })).toBe(text)
  })
})
