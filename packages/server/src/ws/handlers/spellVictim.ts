import type { ServerEvent } from 'shared'
import type { PlayerCombatState } from '../../combat/playerState.js'
import type { LiveCharacter, LiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import { refreshCombatState, type RefreshCombatStateDeps } from '../refreshCombatState.js'
import { makeErrorEvent } from '../serverEvent.js'
import { TARGET_STATE_MISSING_MESSAGE } from './attackCommon.js'

/**
 * 사람 대상 주문(공격·디버프)의 피해자 준비 — 실행기 두 곳(`offensiveAtPlayer.ts`·`debuffAtPlayer.ts`)의 첫 단계다.
 * 그 뒤의 실행·통지·되쓰기는 주문마다 달라 각 실행기가 맡는다.
 */

/** 피해자 준비 의존 — 라이브 엔트리 조회와 전투상태 재조립. */
type SpellVictimDeps = RefreshCombatStateDeps & {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get'>
}

/**
 * 피해자 라이브 엔트리를 찾고 최신 문서로 전투상태를 재조립해 등록한다(`refreshCombatState`).
 *
 * @returns 라이브 엔트리와 새 전투상태. 라이브 엔트리나 등록 전투상태가 없으면 undefined.
 */
export function prepareSpellVictim(
  deps: SpellVictimDeps,
  victimId: string,
  now: number,
): { readonly victim: LiveCharacter; readonly victimState: PlayerCombatState } | undefined {
  const victim = deps.liveRegistry.get(victimId)
  if (victim === undefined) return undefined
  const victimState = refreshCombatState(deps, victim, now)
  if (victimState === undefined) return undefined
  return { victim, victimState }
}

/** 피해자 준비 실패 응답 — `[...해제 선두, error{internal}]`. */
export function spellVictimMissing(
  lead: readonly ServerEvent[],
  correlationId: string | undefined,
): readonly ServerEvent[] {
  return [...lead, makeErrorEvent('internal', TARGET_STATE_MISSING_MESSAGE, correlationId)]
}
