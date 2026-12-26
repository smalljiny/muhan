import { describe, expect, it } from 'vitest'

import { createOptions } from './createOptions.js'
import { CREATE_PROMPT_IDS, decideCreateInput, type CreateProgress, type CreateStep } from './sessionFsm.js'

const COLLECTED: CreateProgress['collected'] = {
  name: '아무개',
  gender: 1,
  class: 4,
  stats: [12, 10, 12, 10, 10],
  weapon: 2,
  alignment: 1,
  race: 5,
}

function decide(step: CreateStep, value: string) {
  return decideCreateInput(
    { step, collected: COLLECTED },
    { type: 'session:reply', promptId: CREATE_PROMPT_IDS[step], value },
  )
}

function labels(step: CreateStep): string[] {
  return (createOptions(step) ?? []).map((option) => `${option.value} ${option.label}`)
}

describe('createOptions', () => {
  it('글로 답하는 단계에는 선택지가 없다', () => {
    expect(createOptions('name')).toBeUndefined()
    expect(createOptions('stats')).toBeUndefined()
  })

  it('원작이 고르게 하던 이름을 저장하는 코드와 짝짓는다', () => {
    expect(labels('gender')).toEqual(['1 남자', '2 여자'])
    // 직업 코드는 mtype.h의 ASSASSIN(1)~THIEF(8)이다.
    expect(labels('class')).toEqual([
      '1 자객', '2 권법가', '3 불제자', '4 검사', '5 도술사', '6 무사', '7 포졸', '8 도둑',
    ])
    expect(labels('weapon')).toEqual(['1 도', '2 검', '3 봉', '4 창', '5 궁'])
    expect(labels('alignment')).toEqual(['1 선함', '2 악함'])
    // 원작 메뉴의 번호가 아니라 저장하는 종족 코드다(DWARF 1 ~ GNOME 8).
    expect(labels('race')).toEqual([
      '1 난장이족', '2 용신족', '3 요괴족', '4 토신족', '5 인간족', '6 도깨비족', '7 거인족', '8 땅귀신족',
    ])
    expect(labels('confirm')).toEqual(['yes 이 캐릭터로 시작'])
  })

  it.each(['gender', 'class', 'weapon', 'alignment', 'race', 'confirm'] as const)(
    '%s 단계의 모든 선택지를 판정이 받는다',
    (step) => {
      const options = createOptions(step) ?? []
      expect(options.length).toBeGreaterThan(0)
      for (const { value } of options) expect(decide(step, value).kind).not.toBe('reject')
    },
  )
})

describe('직업 범위', () => {
  // 9 이상은 무적·초인·운영자·관리자다. 원작 create_ply는 1~8만 받는다(command1.c create_ply case 3).
  it.each(['0', '-1', '9', '10', '11', '12', '13', '1.5', ''])('고를 수 없는 직업 %j를 거부한다', (value) => {
    expect(decide('class', value)).toEqual({ kind: 'reject', code: 'session_state' })
  })
})
