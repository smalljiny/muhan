import { applyVitals } from '../../combat/applyVitals.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import type { MarriageHandlerDeps } from '../marriageDeps.js'

/**
 * 배우자 이름을 라이브 캐릭터에 적는다(marriage-commands 스펙 §3.4). `null`은 해제다.
 *
 * 등록 전투상태가 있으면 현재 hp·mp를 얹은 문서에 적는다 — 세션 중 hp·mp의 기준은 전투상태라, 되쓰지 않으면
 * 낡은 문서 hp가 저장된다(`playTimeWiring.ts` 선례). 배우자는 전투 입력이 아니라 전투상태를 다시 조립하지 않는다.
 *
 * `live`는 호출하는 동기 구간에서 방금 읽은 엔트리여야 한다.
 */
export function commitSpouse(
  deps: Pick<MarriageHandlerDeps, 'liveRegistry' | 'combatRegistry' | 'markCharacterDirty'>,
  live: LiveCharacter,
  spouseName: string | null,
): void {
  const id = live.character._id
  const combat = deps.combatRegistry.get(id)
  const current = combat === undefined ? live.character : applyVitals(live.character, combat)
  const character = { ...current, spouseName }
  deps.liveRegistry.register({ ...live, character })
  deps.markCharacterDirty(id, character)
}
