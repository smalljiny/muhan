import { describe, it, expect } from 'vitest'
import { serverEventSchema } from 'shared'
import type { KillQuestResult } from '../quest/killQuest.js'
import { killQuestEventsFor } from './killQuestEvents.js'

/** 처치 임무 결과를 와이어 이벤트로 바꾸는 단일 지점(monster-kill-quests 스펙 §3.5). */
const completed = (characterId: string, experience: number): KillQuestResult => ({
  characterId,
  outcome: { kind: 'completed', experience },
})
const already = (characterId: string): KillQuestResult => ({
  characterId,
  outcome: { kind: 'alreadyCompleted' },
})

describe('killQuestEventsFor', () => {
  it('그 사람의 결과만 처치 순서대로 바꾼다', () => {
    const events = killQuestEventsFor([completed('a', 500), completed('b', 7), already('a')], 'a')

    expect(events).toEqual([
      { type: 'quest:completed', source: 'kill', experience: 500 },
      { type: 'quest:alreadyCompleted' },
    ])
    for (const event of events) expect(serverEventSchema.safeParse(event).success).toBe(true)
  })

  it('결과가 없거나 다른 사람의 것뿐이면 빈 목록이다', () => {
    expect(killQuestEventsFor([], 'a')).toEqual([])
    expect(killQuestEventsFor([already('b')], 'a')).toEqual([])
  })
})
