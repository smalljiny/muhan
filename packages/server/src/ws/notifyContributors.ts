import type { ServerEvent } from 'shared'
import type { LiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { characterStatsEvent } from './characterStatsEvent.js'
import { killQuestEventsFor } from './killQuestEvents.js'
import type { OpenerAwards } from './withOpenerAwards.js'

/** `notifyContributors`가 소비하는 최소 의존성(레지스트리 조회 + 캐릭터 단위 전송). */
export interface NotifyContributorsDeps {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get'>
  readonly sendToCharacter: (characterId: string, event: ServerEvent) => void
}

/**
 * 처치 기여자 통지(스펙 §3.5·G5) — 시전자·공격자(`actorId`)를 뺀 각 수령자에게 레지스트리의 **최신** 문서로
 * `character:stats`를 1건씩 보낸다. 사망 seam이 경험치를 올린 새 엔트리를 등록했으므로 그 문서를 읽는다.
 * 기여자 문서는 행위자 되쓰기(행위자 엔트리만 교체)와 무관하므로, 되쓰기 앞에서 불러도 같은 최신 문서다.
 * 처치 임무를 받은 사람에게는 그 `character:stats` 바로 뒤에 임무 이벤트를 보낸다(monster-kill-quests 스펙 §3.4).
 * 미등록 id는 건너뛴다(통지할 라이브 대상이 없다). 행위자 본인은 핸들러 반환 이벤트가 맡는다.
 * `now`는 호출 핸들러가 명령당 1회 읽은 틱으로, 유효 최대치(활성 잠력격발 +100) 판정 시점이다.
 */
export function notifyContributors(
  deps: NotifyContributorsDeps,
  { awardedIds, quests }: OpenerAwards,
  actorId: string,
  now: number,
): void {
  for (const id of awardedIds) {
    if (id === actorId) continue
    const contributor = deps.liveRegistry.get(id)
    if (contributor === undefined) continue
    deps.sendToCharacter(id, characterStatsEvent(contributor.character, now))
    for (const event of killQuestEventsFor(quests, id)) deps.sendToCharacter(id, event)
  }
}
