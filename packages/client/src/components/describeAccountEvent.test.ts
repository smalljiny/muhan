import { describe, expect, it } from 'vitest'

import { describeAccountEvent } from './describeAccountEvent'

// describeAccountEvent의 계정 명령 결과·설정 목록 문구 테스트(account-environment-commands 스펙 §3.5·D10).
// 원본 문구: command1.c:473 작별, command8.c:748 저장, command5.c set()의 패거리귀환·수동공격 줄(c5:943-949·962-965),
// flag_list()의 머리·도망수치 줄(`%-6d`)·패거리귀환 줄(`  패거리귀환: %s`, ` 설정 `/`미설정`).
// 수신 거부 세 줄은 flag_list() 머리 바로 아래 원본 순서(c5:852-854)다 — `  이야기듣기: %s`·`  잡담듣기  : %s`·
// `  환호듣기  : %s`, 거부가 꺼져 있으면(듣는 중) ` 설정 `, 켜져 있으면 `미설정`. 해제 문구는 c5:993-996·1045-1048.

const LISTENING = { tells: true, broadcast: true, cheer: true } as const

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

  it('renders character:options as the header, the refusal rows, the threshold row, and the family recall row', () => {
    expect(
      describeAccountEvent({
        type: 'character:options',
        wimpy: 30,
        familyRecall: true,
        ...LISTENING,
      }),
    ).toBe(
      '현재 설정 상태:\n' +
        '  이야기듣기:  설정 \n' +
        '  잡담듣기  :  설정 \n' +
        '  환호듣기  :  설정 \n' +
        '  도망수치  : 30    \n' +
        '  패거리귀환:  설정 ',
    )
  })

  it('renders familyRecall:false as 미설정', () => {
    expect(
      describeAccountEvent({
        type: 'character:options',
        wimpy: null,
        familyRecall: false,
        ...LISTENING,
      }),
    ).toBe(
      '현재 설정 상태:\n  이야기듣기:  설정 \n  잡담듣기  :  설정 \n  환호듣기  :  설정 \n  도망수치  : 미설정\n  패거리귀환: 미설정',
    )
  })

  it.each([
    ['tells', '  이야기듣기: 미설정'],
    ['broadcast', '  잡담듣기  : 미설정'],
    ['cheer', '  환호듣기  : 미설정'],
  ] as const)('renders a refused %s row as 미설정', (key, row) => {
    const text = describeAccountEvent({
      type: 'character:options',
      wimpy: null,
      familyRecall: false,
      ...LISTENING,
      [key]: false,
    })

    expect(text?.split('\n')).toContain(row)
    expect(text?.split('\n').filter((line) => line.endsWith('미설정'))).toHaveLength(3)
  })

  it.each([
    ['tells', '이제부터 개인적인 이야기를 듣습니다.'],
    ['broadcast', '이제부터 잡담을 듣습니다.'],
  ] as const)('renders character:optionCleared{%s} with the oracle sentence', (option, text) => {
    expect(describeAccountEvent({ type: 'character:optionCleared', option })).toBe(text)
  })

  it('omits the help line and the unported option rows (D10)', () => {
    const text = describeAccountEvent({
      type: 'character:options',
      wimpy: 30,
      familyRecall: true,
      ...LISTENING,
    })

    expect(text?.split('\n')).toHaveLength(6)
    expect(text).not.toContain('설정 도움말')
    for (const label of ['묘사보기', '소환', '행삽입', '반향', '출구']) {
      expect(text).not.toContain(label)
    }
  })

  it('returns undefined for events it does not own', () => {
    expect(describeAccountEvent({ type: 'debug:echo:result', text: '퐁' })).toBeUndefined()
  })
})
