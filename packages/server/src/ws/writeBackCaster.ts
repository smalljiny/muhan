import type { Character, ServerEvent } from 'shared'
import { applyVitals } from '../combat/applyVitals.js'
import type { PlayerCombatState } from '../combat/playerState.js'
import type { LiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../world/markCharacterDirty.js'
import { refreshCombatState, type RefreshCombatStateDeps } from './refreshCombatState.js'
import { makeErrorEvent } from './serverEvent.js'

/** 시전자 라이브 재조회 실패 문구 — 시전 실행기들이 공유한다. */
export const LIVE_MISSING_MESSAGE = '캐릭터 라이브 상태를 찾을 수 없습니다'

/** 되쓰기 재조회 실패 응답 — `error{internal}`(명령 id 반향). 시전 실행기들이 `writeBackCaster` 실패 때 쓴다. */
export function liveMissingError(correlationId: string | undefined): ServerEvent {
  return makeErrorEvent('internal', LIVE_MISSING_MESSAGE, correlationId)
}

/** 시전자 되쓰기 의존 — 라이브 재조회·교체, 재조립, 마킹. */
export interface WriteBackCasterDeps extends RefreshCombatStateDeps {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get' | 'register'>
  readonly markCharacterDirty: MarkCharacterDirty
}

/**
 * 시전자 되쓰기 — 실행이 전투상태에 남긴 HP·MP를 라이브 문서에 옮기고 확정한다. 시전 실행기가 공유한다.
 *
 * 단계: 라이브 재조회 → `applyVitals`(HP·MP) → (선택) `transform`(예: 영역 성장) → `liveRegistry.register` →
 * `refreshCombatState`(flags 재합성·carry 보존 재조립) → `markCharacterDirty` 1회.
 *
 * ## ★ 되쓰기 직전에 재조회한다
 * 실행 중 사망 seam이 경험치를 올린 새 엔트리를 등록했을 수 있다 — 시작 시점 엔트리로 되쓰면 그 경험치가
 * 사라진다(attack.ts 헤더와 같은 불변식).
 *
 * @returns 확정한 문서. 재조회에 실패하면 아무것도 쓰지 않고 undefined다(실행 결과는 이미 적용된 부분 반영
 *   상태 — attack 선례). 호출자는 `error{internal}`로 응답한다.
 */
export function writeBackCaster(
  deps: WriteBackCasterDeps,
  casterId: string,
  state: PlayerCombatState,
  now: number,
  transform: (character: Character) => Character = (character) => character,
): Character | undefined {
  const relive = deps.liveRegistry.get(casterId)
  if (relive === undefined) return undefined
  const character = transform(applyVitals(relive.character, state))
  const nextLive = { ...relive, character }
  deps.liveRegistry.register(nextLive)
  refreshCombatState(deps, nextLive, now)
  deps.markCharacterDirty(casterId, character)
  return character
}
