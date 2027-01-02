import { clientCommandSchema, CREATION_STAT_TOTAL } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import {
  canLower,
  canRaise,
  changeStat,
  INITIAL_DRAFT,
  missingFields,
  nameProblem,
  remainingPoints,
  requestOf,
  type CharacterDraft,
} from './characterDraft'

// 만들던 캐릭터와 아직 정하지 않은 칸의 규칙(character-create-screen 스펙 §3.4).

const FULL: CharacterDraft = {
  name: ' 한별 ',
  gender: 2,
  class: 4,
  race: 5,
  stats: [12, 10, 12, 10, 10],
  weapon: 2,
  alignment: 1,
}

describe('처음 상태', () => {
  it('고른 것이 없고 능력치만 원작의 예에서 시작한다', () => {
    expect(INITIAL_DRAFT).toEqual({
      name: '',
      gender: null,
      class: null,
      race: null,
      stats: [12, 10, 12, 10, 10],
      weapon: null,
      alignment: null,
    })
    expect(missingFields(INITIAL_DRAFT)).toEqual(['이름', '성별', '직업', '종족', '무기', '성향'])
    expect(requestOf(INITIAL_DRAFT)).toBeNull()
  })
})

describe('아직 정하지 않은 칸', () => {
  it.each([
    ['name', '이름', '   '],
    ['gender', '성별', null],
    ['class', '직업', null],
    ['race', '종족', null],
    ['weapon', '무기', null],
    ['alignment', '성향', null],
  ] as const)('%s만 없으면 %s만 나오고 보낼 것이 없다', (field, label, empty) => {
    const draft = { ...FULL, [field]: empty }

    expect(missingFields(draft)).toEqual([label])
    expect(requestOf(draft)).toBeNull()
  })

  it('다 고르면 없고, 앞뒤 공백을 뺀 이름과 보정하지 않은 능력치를 보낸다', () => {
    const request = requestOf(FULL)

    expect(missingFields(FULL)).toEqual([])
    expect(request).toEqual({ ...FULL, name: '한별' })
    expect(
      clientCommandSchema.safeParse({ type: 'session:createCharacter', ...request }).success,
    ).toBe(true)
  })

  it('점수가 남아도 보낼 수 있다', () => {
    expect(requestOf({ ...FULL, stats: [3, 3, 3, 3, 3] })?.stats).toEqual([3, 3, 3, 3, 3])
  })
})

describe('보내기 전의 이름', () => {
  it('비었으면 정하지 않은 것이지 틀린 것이 아니다', () => {
    expect(nameProblem('')).toBeNull()
    expect(nameProblem('  ')).toBeNull()
    expect(nameProblem('한별')).toBeNull()
  })

  it.each([
    ['forbidden_char', '한\u200b별'],
    ['stacked_marks', 'a\u0301\u0301\u0301\u0301'],
    ['space', '한 별'],
    ['too_long', '가'.repeat(41)],
  ] as const)('%s이면 까닭이 있고, 정하지 않은 칸은 아니지만 보낼 것이 없다', (reason, name) => {
    const draft = { ...FULL, name }

    expect(nameProblem(name)).toBe(reason)
    expect(missingFields(draft)).toEqual([])
    expect(requestOf(draft)).toBeNull()
  })
})

describe('능력치', () => {
  it('합의 상한에서 쓴 만큼 뺀 점수가 남는다', () => {
    expect(CREATION_STAT_TOTAL).toBe(54)
    expect(remainingPoints([12, 10, 12, 10, 10])).toBe(0)
    expect(remainingPoints([3, 3, 3, 3, 3])).toBe(39)
  })

  it('남은 점수가 없거나 18이면 올릴 수 없다', () => {
    expect(canRaise([12, 10, 12, 10, 10], 0)).toBe(false)
    expect(canRaise([11, 10, 12, 10, 10], 0)).toBe(true)
    expect(canRaise([18, 10, 10, 10, 3], 0)).toBe(false)
    expect(canRaise([17, 10, 10, 10, 3], 0)).toBe(true)
  })

  it('3이면 내릴 수 없다', () => {
    expect(canLower([4, 10, 12, 10, 10], 0)).toBe(true)
    expect(canLower([3, 10, 12, 10, 10], 0)).toBe(false)
  })

  it('하나만 바꾸고 받은 것은 그대로 둔다', () => {
    const stats = INITIAL_DRAFT.stats

    expect(changeStat(stats, 4, -1)).toEqual([12, 10, 12, 10, 9])
    expect(stats).toEqual([12, 10, 12, 10, 10])
  })
})
