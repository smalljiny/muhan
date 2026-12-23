import type { Character } from 'shared'
import type { PlayerCombatState } from '../combat/playerState.js'
import type { LiveCharacter, LiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../world/markCharacterDirty.js'
import { refreshCombatState, type RefreshCombatStateDeps } from './refreshCombatState.js'

/** 결과 문서 확정 의존 — 재조립(등록 상태 조회·교체)·라이브 교체·마킹. */
export interface CommitRefreshedCharacterDeps extends RefreshCombatStateDeps {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'register'>
  readonly markCharacterDirty: MarkCharacterDirty
}

/**
 * 명령 핸들러가 만든 결과 문서를 확정한다 — (등록 시) 재조립 → 새 전투상태 hp·mp 동기 → 라이브 register →
 * 마킹. 연마(`handlers/train.ts`)와 잠력격발 성공(`handlers/upDmg.ts`)이 공유한다(#249 D5·D13).
 * 전투 능력치에 영향이 없는 문서만 바뀌면 재조립 없는 `commitLiveCharacter`를 쓴다.
 *
 * - **재조립을 맨 앞에 둔다**(스펙 D5, §3.6 "전투상태 동기화" 1단계). 재조립이 던지면 register·마킹 없이 그대로
 *   전파해(라우터가 `error{internal}`로 격리) 라이브 문서·등록 전투상태·저장 대기열이 모두 불변이다. 전투상태
 *   등록은 조립이 끝난 뒤에만 일어난다(`refreshCombatState`).
 * - **새 전투상태 hp·mp in-place 갱신**(스펙 D5, §3.6 "전투상태 동기화" 2단계) — 코딩 규칙(불변성)의 **의도된
 *   예외**다. `toCarry`가 이전 전투상태 hp·mp를 이어받으므로, 맞추지 않으면 세션 중 hp·mp의 진실인 전투상태가
 *   결과 문서를 덮는다. 레지스트리가 그 참조를 보유하고 전투 판정이 같은 객체를 갱신하는 구조라
 *   `ws/applySupportEffect.ts`의 "가변 carve-out"(등록 전투상태 hp·mp in-place 쓰기)과 같은 선례를 따른다.
 *   갱신 대상은 재조립이 돌려준 **새** 상태뿐이라 실패 시 기존 등록 상태는 변이되지 않는다.
 * - 라이브 엔트리는 `{ ...live, character }` 새 객체로 교체한다(인벤토리 등 나머지 필드를 그대로 옮긴다).
 *
 * @returns 새로 등록한 전투상태. 등록 상태가 없으면 undefined.
 */
export function commitRefreshedCharacter(
  deps: CommitRefreshedCharacterDeps,
  live: LiveCharacter,
  character: Character,
  now: number,
): PlayerCombatState | undefined {
  const nextLive: LiveCharacter = { ...live, character }
  const state = refreshCombatState(deps, nextLive, now)
  if (state !== undefined) {
    // 의도된 in-place 갱신(위 JSDoc — D5·§3.6 2단계, applySupportEffect carve-out 선례).
    state.hpCurrent = character.hpCurrent
    state.mpCurrent = character.mpCurrent
  }
  deps.liveRegistry.register(nextLive)
  deps.markCharacterDirty(character._id, character)
  return state
}
