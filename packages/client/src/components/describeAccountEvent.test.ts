import { describe, expect, it } from 'vitest'

import { describeAccountEvent } from './describeAccountEvent'

// describeAccountEvent의 계정 명령 결과 문구 테스트(account-environment-commands 스펙 §3.5).
// 원본 문구: command1.c:473 작별, command8.c:748 저장, command5.c set()의 패거리귀환·수동공격 줄(c5:943-949·962-965),
// 해제 문구 c5:993-996·1045-1048.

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

  it.each([
    ['tells', '이제부터 개인적인 이야기를 듣습니다.'],
    ['broadcast', '이제부터 잡담을 듣습니다.'],
  ] as const)('renders character:optionCleared{%s} with the oracle sentence', (option, text) => {
    expect(describeAccountEvent({ type: 'character:optionCleared', option })).toBe(text)
  })

  it('returns undefined for events it does not own', () => {
    expect(describeAccountEvent({ type: 'debug:echo:result', text: '퐁' })).toBeUndefined()
    expect(
      describeAccountEvent({
        type: 'character:options',
        wimpy: 30,
        familyRecall: true,
        tells: true,
        broadcast: true,
        cheer: true,
      }),
    ).toBeUndefined()
  })
})
