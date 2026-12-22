import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { QUEST_EXP } from './questExp.js'
import { completeQuest, isQuestCompleted, questProgress } from './quests.js'

/** 임무 완료 성질(quest-completion-rewards 스펙 §3.9) — 완료 순서는 결과에 영향을 주지 않는다. */

/** 서로 다른 임무 번호를 임의 순서로 뽑는다. */
const questOrderArb = fc.uniqueArray(fc.integer({ min: 1, max: 128 }), { maxLength: 128 })

/** 번호를 순서대로 완료한 문서와 지급 경험치 합. */
function completeAll(order: readonly number[]) {
  return order.reduce(
    (acc, questnum) => {
      const { character, experience } = completeQuest(acc.character, questnum)
      return { character, granted: acc.granted + experience }
    },
    { character: makeCharacter(), granted: 0 },
  )
}

describe('임무 완료 성질', () => {
  it('어떤 순서로 완료해도 경험치 합은 번호 집합의 합과 같다', () => {
    fc.assert(
      fc.property(questOrderArb, (order) => {
        const expected = QUEST_EXP.filter((_, i) => order.includes(i + 1)).reduce(
          (sum, experience) => sum + experience,
          0,
        )
        const { character, granted } = completeAll(order)

        expect(granted).toBe(expected)
        expect(character.experience).toBe(expected)
      }),
    )
  })

  it('기록은 완료한 번호의 오름차순이고 중복이 없다', () => {
    fc.assert(
      fc.property(questOrderArb, (order) => {
        const recorded = completeAll(order).character.completedQuests ?? []

        expect(recorded).toEqual([...order].sort((a, b) => a - b))
        expect(new Set(recorded).size).toBe(recorded.length)
      }),
    )
  })

  it('진행 수까지는 모두 완료이고 그다음 번호는 완료가 아니다', () => {
    fc.assert(
      fc.property(questOrderArb, (order) => {
        const { character } = completeAll(order)
        const progress = questProgress(character)

        for (let questnum = 1; questnum <= progress; questnum++) {
          expect(isQuestCompleted(character, questnum)).toBe(true)
        }
        if (progress < 128) expect(isQuestCompleted(character, progress + 1)).toBe(false)
      }),
    )
  })
})
