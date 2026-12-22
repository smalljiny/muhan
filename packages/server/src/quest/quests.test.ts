import { characterSchema } from 'shared'
import { describe, expect, it } from 'vitest'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { completeQuest, isQuestCompleted, questProgress } from './quests.js'

/** 임무 완료 순수 규칙(quest-completion-rewards 스펙 §3.2, D1·D4·D9). */

const ALL_QUESTS = Array.from({ length: 128 }, (_, i) => i + 1)

describe('isQuestCompleted', () => {
  it('키가 없거나 빈 배열이면 완료한 임무가 없다', () => {
    expect(isQuestCompleted(makeCharacter(), 1)).toBe(false)
    expect(isQuestCompleted(makeCharacter({ completedQuests: [] }), 1)).toBe(false)
  })

  it('기록에 있는 번호만 완료다', () => {
    const character = makeCharacter({ completedQuests: [5, 11] })

    expect(isQuestCompleted(character, 5)).toBe(true)
    expect(isQuestCompleted(character, 11)).toBe(true)
    expect(isQuestCompleted(character, 6)).toBe(false)
  })

  it('127·128번은 기록을 따르고 129번은 기록이 없어도 완료로 본다(D9)', () => {
    const fresh = makeCharacter()

    expect(isQuestCompleted(fresh, 127)).toBe(false)
    expect(isQuestCompleted(fresh, 128)).toBe(false)
    expect(isQuestCompleted(fresh, 129)).toBe(true)
    expect(isQuestCompleted(makeCharacter({ completedQuests: [128] }), 128)).toBe(true)
  })
})

describe('completeQuest', () => {
  it('번호를 기록하고 표의 경험치를 더한다', () => {
    const { character, experience } = completeQuest(makeCharacter({ experience: 30 }), 5)

    expect(experience).toBe(5000)
    expect(character.experience).toBe(5030)
    expect(character.completedQuests).toEqual([5])
  })

  it('마법 영역 네 칸에 각각 경험치를 9로 나눈 몫을 더한다(D4)', () => {
    const { character } = completeQuest(makeCharacter({ realm: [1, 20, 300, 4000] }), 2)

    // floor(500 / 9) = 55
    expect(character.realm).toEqual([56, 75, 355, 4055])
  })

  it('몫이 0이면 영역은 그대로다', () => {
    const { character, experience } = completeQuest(makeCharacter({ realm: [1, 2, 3, 4] }), 18)

    expect(experience).toBe(5)
    expect(character.realm).toEqual([1, 2, 3, 4])
  })

  it('기록을 숫자 오름차순으로 유지한다', () => {
    const { character } = completeQuest(makeCharacter({ completedQuests: [2, 11] }), 10)

    expect(character.completedQuests).toEqual([2, 10, 11])
  })

  it('손으로 고쳐 어긋난 기록도 정렬하고 중복을 없앤다', () => {
    const { character } = completeQuest(makeCharacter({ completedQuests: [11, 2, 11] }), 3)

    expect(character.completedQuests).toEqual([2, 3, 11])
  })

  it('입력 문서를 바꾸지 않고, 관계없는 필드는 그대로 옮긴다', () => {
    const input = makeCharacter({ completedQuests: [3], realm: [9, 9, 9, 9] })
    const before = structuredClone(input)

    const { character } = completeQuest(input, 1)

    expect(input).toEqual(before)
    expect(character).toEqual({
      ...before,
      completedQuests: [1, 3],
      experience: before.experience + 120,
      realm: [22, 22, 22, 22],
      weaponProficiency: [13, 13, 13, 13, 13],
    })
  })

  it('결과 문서가 스키마를 통과한다', () => {
    const { character } = completeQuest(makeCharacter({ completedQuests: [3] }), 128)

    expect(characterSchema.safeParse(character).success).toBe(true)
  })

  it('이미 완료한 번호면 던진다', () => {
    expect(() => completeQuest(makeCharacter({ completedQuests: [5] }), 5)).toThrow(/5/)
  })

  it('127·128번은 완료할 수 있고 129번은 던진다', () => {
    expect(completeQuest(makeCharacter(), 127).experience).toBe(125)
    expect(completeQuest(makeCharacter(), 128).experience).toBe(125)
    expect(() => completeQuest(makeCharacter(), 129)).toThrow(/129/)
  })

  it.each([0, -1, 1.5, Number.NaN])('임무 번호가 아닌 %s은 던진다', (questnum) => {
    expect(() => completeQuest(makeCharacter(), questnum)).toThrow()
  })
})

describe('questProgress', () => {
  it.each([
    { completedQuests: undefined, expected: 0 },
    { completedQuests: [], expected: 0 },
    { completedQuests: [2], expected: 0 },
    { completedQuests: [1], expected: 1 },
    { completedQuests: [1, 2, 4], expected: 2 },
    { completedQuests: [2, 1], expected: 2 },
    { completedQuests: ALL_QUESTS, expected: 128 },
  ])('1번부터 끊기지 않고 완료한 개수를 센다 — $expected', ({ completedQuests, expected }) => {
    const character = makeCharacter(completedQuests === undefined ? {} : { completedQuests })

    expect(questProgress(character)).toBe(expected)
  })
})
