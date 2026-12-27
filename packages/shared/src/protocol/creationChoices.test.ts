import { describe, expect, it } from 'vitest'

import { classLabel, raceLabel } from '../naming/characterLabels.js'
import {
  ALIGNMENT_CHOICES,
  GENDER_CHOICES,
  LAST_CREATE_CLASS,
  LAST_CREATE_RACE,
  WEAPON_CHOICES,
} from './characterCreation.js'

const coded = (choices: readonly { code: number; name: string }[]) =>
  choices.map(({ code, name }) => `${code} ${name}`)

const labelled = (last: number, label: (code: number) => string) =>
  Array.from({ length: last }, (_, index) => `${index + 1} ${label(index + 1)}`)

describe('만들 때 고르는 값', () => {
  it('원작이 고르게 하던 이름을 저장하는 코드와 짝짓는다', () => {
    expect(coded(GENDER_CHOICES)).toEqual(['1 남자', '2 여자'])
    expect(coded(WEAPON_CHOICES)).toEqual(['1 도', '2 검', '3 봉', '4 창', '5 궁'])
    expect(coded(ALIGNMENT_CHOICES)).toEqual(['1 선함', '2 악함'])
    // 직업 코드는 mtype.h의 ASSASSIN(1)~THIEF(8)이다.
    expect(labelled(LAST_CREATE_CLASS, classLabel)).toEqual([
      '1 자객',
      '2 권법가',
      '3 불제자',
      '4 검사',
      '5 도술사',
      '6 무사',
      '7 포졸',
      '8 도둑',
    ])
    // 원작 메뉴의 번호가 아니라 저장하는 종족 코드다(DWARF 1 ~ GNOME 8).
    expect(labelled(LAST_CREATE_RACE, raceLabel)).toEqual([
      '1 난장이족',
      '2 용신족',
      '3 요괴족',
      '4 토신족',
      '5 인간족',
      '6 도깨비족',
      '7 거인족',
      '8 땅귀신족',
    ])
  })
})
