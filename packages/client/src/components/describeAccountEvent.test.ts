import { describe, expect, it } from 'vitest'

import { describeAccountEvent } from './describeAccountEvent'

// describeAccountEvent의 계정 명령 결과·설정 목록 문구 테스트(account-environment-commands 스펙 §3.5·D10).
// 원본 문구: command1.c:473 작별, command8.c:748 저장, command5.c set()의 패거리귀환·수동공격 줄(c5:943-949·962-965),
// flag_list()의 머리·도망수치 줄(`%-6d`)·패거리귀환 줄(`  패거리귀환: %s`, ` 설정 `/`미설정`).

describe('describeAccountEvent', () => {
  it('renders session:farewell with the oracle farewell sentence', () => {
    expect(describeAccountEvent({ type: 'session:farewell' })).toBe('안녕히 가십시요!')
  })

  it('renders character:saved with the oracle save sentence', () => {
    expect(describeAccountEvent({ type: 'character:saved' })).toBe('저장하였습니다.')
  })

  it.each([
    ['familyRecall', 'set', '패거리 존으로 귀환을 합니다.'],
    ['familyRecall', 'notInFamily', '당신은 패거리에 가입되어 있지 않습니다.'],
    ['manualAttack', 'set', '수동으로 공격합니다.'],
  ] as const)(
    'renders character:optionSet{%s, %s} with the oracle sentence',
    (option, outcome, text) => {
      expect(describeAccountEvent({ type: 'character:optionSet', option, outcome })).toBe(text)
    },
  )

  it('renders character:options as the header, the threshold row, and the family recall row', () => {
    expect(describeAccountEvent({ type: 'character:options', wimpy: 30, familyRecall: true })).toBe(
      '현재 설정 상태:\n  도망수치  : 30    \n  패거리귀환:  설정 ',
    )
  })

  it('renders familyRecall:false as 미설정', () => {
    expect(
      describeAccountEvent({ type: 'character:options', wimpy: null, familyRecall: false }),
    ).toBe('현재 설정 상태:\n  도망수치  : 미설정\n  패거리귀환: 미설정')
  })

  it('omits the help line and the unported option rows (D10)', () => {
    const text = describeAccountEvent({ type: 'character:options', wimpy: 30, familyRecall: true })

    expect(text?.split('\n')).toHaveLength(3)
    expect(text).not.toContain('설정 도움말')
    for (const label of [
      '이야기듣기',
      '잡담듣기',
      '환호듣기',
      '묘사보기',
      '소환',
      '행삽입',
      '반향',
      '출구',
    ]) {
      expect(text).not.toContain(label)
    }
  })

  it('returns undefined for events it does not own', () => {
    expect(describeAccountEvent({ type: 'debug:echo:result', text: '퐁' })).toBeUndefined()
  })
})
