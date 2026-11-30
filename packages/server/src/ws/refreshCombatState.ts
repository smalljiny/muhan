import { composeCharacterFlags } from '../character/flags.js'
import { assemblePlayerCombatState, toCarry } from '../combat/assemblePlayerCombatState.js'
import type { CombatRegistry } from '../combat/combatRegistry.js'
import type { PlayerCombatState } from '../combat/playerState.js'
import type { ObjectTemplateIndex } from '../items/objectTemplate.js'
import type { LiveCharacter } from '../world/liveCharacterRegistry.js'

/** 재조립 의존 — 등록 상태 조회·교체와 장비 템플릿 해석. */
export interface RefreshCombatStateDeps {
  readonly combatRegistry: Pick<CombatRegistry, 'get' | 'register'>
  readonly objectTemplates: ObjectTemplateIndex
}

/**
 * 전투상태 재조립 헬퍼 — 라이브 문서의 `statusEffects`가 바뀐 뒤(특수공격 상태 부여 `ws/statusGrant.ts`,
 * health-pulse의 RPPOIS 부여) 등록된 전투상태를 다시 만든다.
 *
 * 전투상태 `flags`는 조립 시점 스냅샷이라(`playerState.ts`) 문서만 바꾸면 다음 라운드 판정(PBLIND 명중
 * 페널티 등)에 반영되지 않는다. 그래서 `composeCharacterFlags(live.character, now)`로 flags를 다시 합성하고,
 * hp·mp·nextAttackAt은 `toCarry(등록 상태)`로 이어받아 `assemblePlayerCombatState`로 조립한다. 규칙은
 * `liveWorldWiring.ts` place 래퍼·`handlers/attack.ts`의 재조립과 같다(carry 생산자는 `toCarry` 하나).
 *
 * 등록 상태가 없으면 조립하지 않는다 — 전투상태 등록·제거는 진입 래퍼(place/release)의 몫이고, 여기서
 * 새로 만들면 세션 종료 뒤 남은 상태가 생긴다. `composeCharacterFlags` 호출은 연결 계층(ws/)에만 둔다.
 *
 * @returns 새로 등록한 전투상태. 등록 상태가 없으면 undefined.
 */
export function refreshCombatState(
  deps: RefreshCombatStateDeps,
  live: LiveCharacter,
  now: number,
): PlayerCombatState | undefined {
  const registered = deps.combatRegistry.get(live.character._id)
  if (registered === undefined) return undefined
  const flags = composeCharacterFlags(live.character, now)
  const state = assemblePlayerCombatState(live, deps.objectTemplates, flags, toCarry(registered))
  deps.combatRegistry.register(state)
  return state
}
