import type { Character } from 'shared'
import type { LiveCharacter, LiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../world/markCharacterDirty.js'

/** 문서 확정 의존 — 라이브 교체·마킹. 전투 레지스트리가 없어 재조립할 수 없다. */
export interface CommitLiveCharacterDeps {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'register'>
  readonly markCharacterDirty: MarkCharacterDirty
}

/**
 * 전투 능력치에 영향이 없는 문서 변경을 확정한다 — 새 라이브 엔트리 register → 마킹 1회.
 * 전투상태를 다시 조립해야 하는 변경은 `commitRefreshedCharacter`를 쓴다.
 */
export function commitLiveCharacter(
  deps: CommitLiveCharacterDeps,
  live: LiveCharacter,
  character: Character,
): void {
  deps.liveRegistry.register({ ...live, character })
  deps.markCharacterDirty(character._id, character)
}
