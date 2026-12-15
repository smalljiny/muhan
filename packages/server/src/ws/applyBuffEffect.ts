import type { Character } from 'shared'
import { applyVitals } from '../combat/applyVitals.js'
import type { CastHandlerDeps } from './handlers/combatHandlerDeps.js'
import { safeLogError } from './isolate.js'
import { refreshCombatState } from './refreshCombatState.js'

/** 대상 반영 의존 — cast 핸들러 seam의 부분집합이다(송신 seam 없음 — `character:stats`를 보내지 않는다, D8). */
export type ApplyBuffEffectDeps = Pick<
  CastHandlerDeps,
  'liveRegistry' | 'combatRegistry' | 'markCharacterDirty' | 'logger'
>

/**
 * 버프 효과 하나를 대상 플레이어에게 반영한다(#229 스펙 §3.7, D8). 시전자 본인이 대상일 때도 같은 함수를 쓴다.
 * `applySupportEffect.ts`와 같은 쓰기 순서를 따른다.
 *
 * - **옮기는 필드**: `next.buffs`만. `next`는 대상 해석 시점 스냅샷에 효과 핸들러가 버프를 기록한 Character라
 *   다른 필드(hp·경험치 등)는 낡았을 수 있다 — 라이브 문서를 재조회해 그 위에 `buffs`만 덮는다.
 * - **쓰기 순서**: 재조회 → 새 엔트리 `liveRegistry.register` → `refreshCombatState`(전투상태 flags는 조립 시점
 *   스냅샷이라 PPROTE·PINVIS 등과 그에 따른 AC를 다시 합성한다) → 등록 전투상태가 있으면 그 hp·mp를
 *   `applyVitals`로 얹은 문서를 다시 등록(세션 중 hp·mp의 진실은 전투상태 — `statusGrant.ts` 선례, 등록·마킹 문서
 *   일치) → (대상 ≠ 시전자) 그 문서로 `markCharacterDirty` 1회.
 * - **송신 없음**: `character:stats`의 필드(HP·MP·경험치·레벨·스탯·금)가 버프로 바뀌지 않는다.
 * - **대상 = 시전자**: 마킹하지 않는다. 시전자 반영 단계가 이 결과를 재조회해 MP를 쓰고 1회 마킹한다.
 * - **라이브 미등록 대상**(해석과 반영 사이 이탈): 아무것도 쓰지 않고 로그만 남긴다. 던지지 않는다.
 * - **반환**: 반영했으면 true, 건너뛰었으면 false다. 호출자는 true를 은둔법 `concealed` 송신 판단에만 쓴다
 *   (대상·관찰자 통지는 반영 전에 이미 보냈다 — 스펙 §3.4 5단계).
 */
export function applyBuffEffect(
  deps: ApplyBuffEffectDeps,
  targetId: string,
  next: Character,
  now: number,
  casterId: string,
): boolean {
  const live = deps.liveRegistry.get(targetId)
  if (live === undefined) {
    safeLogError(deps.logger)(
      { targetId, casterId },
      '버프 대상이 라이브 상태에 없음 — 반영을 건너뛴다',
    )
    return false
  }
  const buffed = { ...live, character: { ...live.character, buffs: next.buffs } }
  deps.liveRegistry.register(buffed)
  const state = refreshCombatState(deps, buffed, now)
  const character: Character =
    state === undefined ? buffed.character : applyVitals(buffed.character, state)
  if (character !== buffed.character) deps.liveRegistry.register({ ...live, character })
  if (targetId !== casterId) deps.markCharacterDirty(targetId, character)
  return true
}
