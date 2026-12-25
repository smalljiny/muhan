// 임무 완료·이미 완료 안내 이벤트의 로그 문구를 만드는 순수 함수(quest-completion-rewards 스펙 §3.5·§3.6,
// monster-kill-quests 스펙 §3.5).
// describeEvent는 위임만 한다. 문장은 shared `QUEST_TEXT`가 단일 출처이고, 여기서는 공백으로 이어 한 행을 만든다.
import { QUEST_TEXT, type ServerEvent } from 'shared/protocol'

/** 임무 이벤트면 표시 문구를, 아니면 undefined를 돌려준다. */
export function describeQuestEvent(event: ServerEvent): string | undefined {
  if (event.type === 'quest:alreadyCompleted') return QUEST_TEXT.alreadyCompleted
  if (event.type !== 'quest:completed') return undefined
  return QUEST_TEXT[event.source](event.experience).join(' ')
}
