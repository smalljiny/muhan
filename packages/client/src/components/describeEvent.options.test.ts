import { describe, expect, it } from 'vitest'

import { describeEvent } from './describeEvent'

// describeEvent의 설정 목록·해제 문구 테스트(#198) — describeEvent.test.ts가 800줄 상한에 가까워 새 파일에 둔다.
// 원본 문구: command5.c flag_list()의 머리·수신 거부 세 줄·도망수치 줄(`%-6d`)·패거리귀환 줄, clear()의 해제 문장.

const LISTENING = { tells: true, broadcast: true, cheer: true } as const
const HEAD = '현재 설정 상태:\n  이야기듣기:  설정 \n  잡담듣기  :  설정 \n  환호듣기  :  설정 \n'

describe('describeEvent character options', () => {
  it('renders character:options with the header and a left-aligned 6-wide threshold', () => {
    expect(
      describeEvent({ type: 'character:options', wimpy: 30, familyRecall: false, ...LISTENING }),
    ).toBe(`${HEAD}  도망수치  : 30    \n  패거리귀환: 미설정`)
  })

  it('renders character:options{wimpy:null} as 미설정', () => {
    expect(
      describeEvent({ type: 'character:options', wimpy: null, familyRecall: false, ...LISTENING }),
    ).toBe(`${HEAD}  도망수치  : 미설정\n  패거리귀환: 미설정`)
  })

  it('does not pad a threshold wider than 6 digits', () => {
    expect(
      describeEvent({
        type: 'character:options',
        wimpy: 1234567,
        familyRecall: false,
        ...LISTENING,
      }),
    ).toBe(`${HEAD}  도망수치  : 1234567\n  패거리귀환: 미설정`)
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
