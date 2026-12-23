import type { ServerEvent } from 'shared'
import type { KillQuestOutcome, KillQuestResult } from '../quest/killQuest.js'

/**
 * 처치 임무 결과를 와이어 이벤트로 바꾸는 단일 지점(monster-kill-quests 스펙 §3.4·§3.5).
 *
 * 응답(명령)·기여자 통지·라운드 통지기가 함께 쓴다. 보내는 자리는 세 곳 모두 그 사람의 `character:stats`
 * 바로 뒤다.
 */

function toEvent(outcome: KillQuestOutcome): ServerEvent {
  return outcome.kind === 'completed'
    ? { type: 'quest:completed', source: 'kill', experience: outcome.experience }
    : { type: 'quest:alreadyCompleted' }
}

/** `characterId`가 받은 결과만 처치 순서대로 바꾼다. 다른 사람의 결과는 싣지 않는다. */
export function killQuestEventsFor(
  quests: readonly KillQuestResult[],
  characterId: string,
): readonly ServerEvent[] {
  return quests
    .filter((quest) => quest.characterId === characterId)
    .map((quest) => toEvent(quest.outcome))
}
