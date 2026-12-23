import type { Character } from 'shared'
import { completeQuest, isQuestCompleted } from './quests.js'

/**
 * quest/killQuest — 임무 번호가 붙은 몬스터의 처치 임무 순수 규칙(monster-kill-quests 스펙 §3.2·§3.3).
 *
 * 받을 사람을 고르고 적립 문서에 완료를 얹는 일만 한다. 등록·저장 표시·격리는 사망 seam
 * (`ws/assembleDeathSeams.ts`)이, 전송은 결과를 받는 쪽이 한다.
 */

/** 처치 임무의 결과 — 새로 완료하고 받은 경험치 또는 이미 완료함(creature.c:598-607). */
export type KillQuestOutcome =
  | { readonly kind: 'completed'; readonly experience: number }
  | { readonly kind: 'alreadyCompleted' }

/** 사망 1건의 임무 결과 — 라이브에 확정된 뒤에만 관찰자에게 넘어간다. */
export interface KillQuestResult {
  readonly characterId: string
  readonly outcome: KillQuestOutcome
}

/** 완료를 적용한 문서와 결과. 이미 완료했으면 문서는 받은 그대로다. */
export interface AppliedKillQuest {
  readonly character: Character
  readonly outcome: KillQuestOutcome
}

/**
 * 받을 한 사람을 고른다 — 적립할 사람들(적 목록 순서) 가운데 마지막이다(D1).
 *
 * 원본은 적 목록을 도는 변수를 그대로 써서 목록의 마지막 사람에게 준다. 접속하지 않은 사람은 적립할 사람에
 * 들지 않으므로 원본의 널 포인터 경우가 없다. 임무 번호가 0 이하면(0은 임무 없음) 아무도 받지 않는다.
 */
export function selectKillQuestRecipient<T>(
  questnum: number,
  credited: readonly T[],
): T | undefined {
  return questnum > 0 ? credited.at(-1) : undefined
}

/** 적립 문서에 임무 완료를 얹는다. 임무 표에 없는 번호면 `completeQuest`가 던진다. */
export function applyKillQuest(character: Character, questnum: number): AppliedKillQuest {
  if (isQuestCompleted(character, questnum)) {
    return { character, outcome: { kind: 'alreadyCompleted' } }
  }
  const completion = completeQuest(character, questnum)
  return {
    character: completion.character,
    outcome: { kind: 'completed', experience: completion.experience },
  }
}
