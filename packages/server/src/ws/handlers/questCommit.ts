import type { Character, ObjectInstance, OwnedObject, ServerEvent } from 'shared'
import { applyVitals } from '../../combat/applyVitals.js'
import { completeQuest } from '../../quest/quests.js'
import type { MarkObjectDeleted } from '../../save/markObjectDeleted.js'
import type { MarkObjectDirty } from '../../save/markObjectDirty.js'
import type { LiveCharacter, LiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../../world/markCharacterDirty.js'
import { characterStatsEvent, type CharacterStatsEvent } from '../characterStatsEvent.js'
import { refreshCombatState, type RefreshCombatStateDeps } from '../refreshCombatState.js'

/**
 * 임무 완료를 라이브 문서에 확정하는 공용 단계(quest-completion-rewards 스펙 §3.3) — 줍기·교환·대화 주기가 같이 쓴다.
 *
 * 판정부터 저장 표시까지 한 동기 구간이어야 하므로 이 모듈의 함수는 모두 동기다. 호출 순서는 이렇다.
 * 1. `prepareQuestCompletion` — 실패할 수 있는 일을 상태 변경 없이 끝낸다. 소유 문서 변환·검증도 이 앞뒤에서 끝낸다.
 * 2. 줍기만: 바닥에서 물건을 뺀다.
 * 3. `commitQuestCompletion` — 라이브 등록, 저장 표시, 전투상태 재조립.
 *
 * 핸들러 모듈이나 아이템 명령 묶음을 import하면 순환이 생기므로 의존은 구조적 타입으로만 받는다.
 */

type QuestCompletedEvent = Extract<ServerEvent, { type: 'quest:completed' }>

/** 확정 의존 — 모두 이미 조립된 인스턴스를 참조로 받는다. */
export interface QuestCommitDeps extends RefreshCombatStateDeps {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'register'>
  readonly markObjectDirty: MarkObjectDirty
  readonly markCharacterDirtyRelocating: MarkCharacterDirty
  /** 내놓은 물건이 있는 갈래(교환)만 싣는다. */
  readonly markObjectDeleted?: MarkObjectDeleted
}

/** 준비 결과 — 아직 어디에도 반영하지 않았다. */
export interface PreparedQuestCompletion {
  /** 전투 중 체력·도력, 완료 기록, 경험치, 영역 숙련을 모두 담은 새 문서. */
  readonly character: Character
  /** 완료마다 지급한 경험치 — `questnums` 순서. */
  readonly experiences: readonly number[]
  /** 새 문서로 만든 본인 스탯 응답. */
  readonly stats: CharacterStatsEvent
}

/**
 * 완료를 적용한 새 문서와 응답 값을 만든다. 상태를 바꾸지 않으며, 던지면 아무것도 바뀌지 않은 것이다.
 *
 * 세션 중 체력·도력의 기준은 전투상태라, 등록돼 있으면 먼저 얹어야 저장 문서가 옛 값으로 되돌아가지 않는다.
 *
 * @param character 완료 말고 이번 명령이 바꾼 값(주운 금화 등)까지 담은 문서
 * @param questnums 완료할 번호 — 아직 완료하지 않은 서로 다른 번호여야 한다(판정은 호출 전에 끝낸다)
 */
export function prepareQuestCompletion(
  deps: { readonly combatRegistry: Pick<RefreshCombatStateDeps['combatRegistry'], 'get'> },
  character: Character,
  questnums: readonly number[],
  now: number,
): PreparedQuestCompletion {
  const state = deps.combatRegistry.get(character._id)
  let completed = state === undefined ? character : applyVitals(character, state)
  const experiences: number[] = []
  for (const questnum of questnums) {
    const result = completeQuest(completed, questnum)
    completed = result.character
    experiences.push(result.experience)
  }
  return { character: completed, experiences, stats: characterStatsEvent(completed, now) }
}

/** 확정 입력. */
export interface QuestCommit {
  /** 판정에 쓴 라이브 엔트리 — 문서와 소지품 말고는 그대로 이어받는다. */
  readonly live: LiveCharacter
  /** `prepareQuestCompletion`이 만든 문서. */
  readonly character: Character
  /** 물건을 넣고 뺀 새 소지품. */
  readonly inventory: readonly ObjectInstance[]
  /** 새로 생긴 소유 문서(금화면 없음). */
  readonly addedDocs: readonly OwnedObject[]
  /** 내놓아 없어진 물건 id(교환만). */
  readonly deletedIds: readonly string[]
}

/**
 * 준비한 완료를 확정한다.
 *
 * 저장 표시는 새 물건 → 캐릭터(꼬리 이동) → 내놓은 물건 순서다. 캐릭터만 저장된 채 중단되면 완료 기록만 남아
 * 물건을 영영 얻을 수 없다(D5). 전투상태 재조립은 마지막이라 던져도 라이브와 저장 대상이 어긋나지 않는다(D6).
 */
export function commitQuestCompletion(
  deps: QuestCommitDeps,
  commit: QuestCommit,
  now: number,
): void {
  const { character, inventory, addedDocs, deletedIds } = commit
  const { markObjectDeleted } = deps
  if (deletedIds.length > 0 && markObjectDeleted === undefined) {
    throw new Error('commitQuestCompletion: 지울 물건이 있는데 markObjectDeleted가 없다')
  }

  const live: LiveCharacter = { ...commit.live, character, inventory }
  deps.liveRegistry.register(live)
  for (const doc of addedDocs) deps.markObjectDirty(doc)
  deps.markCharacterDirtyRelocating(character._id, character)
  for (const id of deletedIds) markObjectDeleted?.(id)
  refreshCombatState(deps, live, now)
}

/** 완료마다 본인에게 보낼 `quest:completed` — `experiences` 순서. */
export function questCompletedEvents(
  source: QuestCompletedEvent['source'],
  experiences: readonly number[],
): readonly QuestCompletedEvent[] {
  return experiences.map((experience) => ({ type: 'quest:completed', source, experience }))
}
