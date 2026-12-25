import { describe, expect, it } from 'vitest'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { applyKillQuest, selectKillQuestRecipient } from './killQuest.js'

/** 처치 임무의 순수 판정 — 받을 사람 고르기와 적립 문서에 완료를 얹는 규칙(monster-kill-quests 스펙 §3.2·§3.3). */

describe('selectKillQuestRecipient', () => {
  it.each([
    ['한 사람', ['p1'], 'p1'],
    ['여러 사람이면 목록의 마지막', ['p1', 'p2', 'p3'], 'p3'],
    ['받을 사람이 없음', [], undefined],
  ])('%s', (_name, credited, expected) => {
    expect(selectKillQuestRecipient(13, credited)).toBe(expected)
  })

  it.each([0, -1])('임무 번호가 %s이면 아무도 받지 않는다', (questnum) => {
    expect(selectKillQuestRecipient(questnum, ['p1', 'p2'])).toBeUndefined()
  })
})

describe('applyKillQuest', () => {
  it('완료하지 않은 임무면 완료를 적용한 새 문서와 경험치를 돌려준다', () => {
    const character = makeCharacter({ experience: 100, completedQuests: [1] })

    const applied = applyKillQuest(character, 13)

    expect(applied.outcome).toEqual({ kind: 'completed', experience: 500_000 })
    expect(applied.character).toMatchObject({
      experience: 500_100,
      completedQuests: [1, 13],
      realm: [55_555, 55_555, 55_555, 55_555],
    })
    // 입력 문서는 그대로다.
    expect(character).toMatchObject({ experience: 100, completedQuests: [1] })
  })

  it('이미 완료한 임무면 같은 문서와 이미 완료 결과를 돌려준다', () => {
    const character = makeCharacter({ experience: 100, completedQuests: [13] })

    const applied = applyKillQuest(character, 13)

    expect(applied.outcome).toEqual({ kind: 'alreadyCompleted' })
    expect(applied.character).toBe(character)
  })

  it('임무 표에 없는 번호면 던진다', () => {
    expect(() => applyKillQuest(makeCharacter(), 1.5)).toThrow('임무 번호가 아님')
  })
})
