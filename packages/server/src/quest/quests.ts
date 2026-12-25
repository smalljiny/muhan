import type { Character } from 'shared'
import { addProficiencyShare } from '../combat/weaponProficiency.js'
import { QUEST_EXP } from './questExp.js'

/**
 * quest/quests — 임무 완료 판정·적용 순수 규칙(quest-completion-rewards 스펙 §3.2).
 *
 * 입력을 바꾸지 않고 새 Character를 돌려준다. 라이브 반영과 저장 표시는 핸들러나 사망 seam
 * (`ws/assembleDeathSeams.ts`)이 하고, 알림은 그 결과를 받는 쪽이 한다.
 */

/** 기록할 수 있는 가장 큰 임무 번호 — 원본 완료 비트 `quests[16]`의 128개(mstruct.h:198). */
const QUEST_MAX = 128
/** 원본 `add_prof`가 경험치를 나누는 수 — 무기 숙련 5종 + 마법 영역 4종(command10.c:376-398). */
const QUEST_PROFICIENCY_DIVISOR = 9

/** 완료를 적용한 새 문서와 지급한 경험치. */
export interface QuestCompletion {
  character: Character
  experience: number
}

/** 이미 완료한 임무인가. 표 밖(128 초과) 번호는 완료한 것으로 보아 보상을 막는다(D9). */
export function isQuestCompleted(character: Character, questnum: number): boolean {
  return questnum > QUEST_MAX || (character.completedQuests ?? []).includes(questnum)
}

/**
 * 임무 완료를 적용한다 — 번호 기록, 경험치, 마법 영역 네 칸과 무기 숙련 다섯 칸의 몫(D4).
 *
 * 호출 전에 `isQuestCompleted`로 판정하는 것이 계약이다. 이미 완료했거나 임무 번호가 아니면 던진다.
 */
export function completeQuest(character: Character, questnum: number): QuestCompletion {
  if (isQuestCompleted(character, questnum)) {
    throw new Error(`completeQuest: 이미 완료한 임무 ${questnum}`)
  }
  const experience = QUEST_EXP[questnum - 1]
  if (experience === undefined) throw new Error(`completeQuest: 임무 번호가 아님 ${questnum}`)

  const share = Math.floor(experience / QUEST_PROFICIENCY_DIVISOR)
  const [earth, wind, fire, water] = character.realm
  const recorded = new Set([...(character.completedQuests ?? []), questnum])
  return {
    character: {
      ...character,
      experience: character.experience + experience,
      realm: [earth + share, wind + share, fire + share, water + share],
      weaponProficiency: addProficiencyShare(character, share),
      completedQuests: [...recorded].sort((a, b) => a - b),
    },
    experience,
  }
}

/** 1번부터 끊기지 않고 완료한 임무 개수(0~128) — 정보 화면의 임무 줄이 쓴다(command4.c:377-380). */
export function questProgress(character: Character): number {
  const completed = new Set(character.completedQuests)
  let progress = 0
  while (progress < QUEST_MAX && completed.has(progress + 1)) progress += 1
  return progress
}
