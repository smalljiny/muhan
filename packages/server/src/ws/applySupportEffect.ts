import {
  clampVital,
  resolveEffectiveHpMax,
  resolveEffectiveMpMax,
  type Character,
  type ObjectInstance,
  type SupportEffect,
} from 'shared'
import { applyVitals } from '../combat/applyVitals.js'
import { clearFear, CURE_CLEARERS } from '../combat/statusEffects.js'
import { uncurseEquipped } from '../items/uncurse.js'
import type { LiveCharacter } from '../world/liveCharacterRegistry.js'
import { characterStatsEvent } from './characterStatsEvent.js'
import type { CastHandlerDeps } from './handlers/combatHandlerDeps.js'
import { isolateCall, safeLogError } from './isolate.js'
import { refreshCombatState } from './refreshCombatState.js'

/** 대상 반영 의존 — cast 핸들러 seam의 부분집합이다(새 의존성 없음, 스펙 §3.4 조립). */
export type ApplySupportEffectDeps = Pick<
  CastHandlerDeps,
  | 'liveRegistry'
  | 'combatRegistry'
  | 'markCharacterDirty'
  | 'sendToCharacter'
  | 'logger'
  | 'spellWorld'
>

/** 반영 대상 HP·MP 쌍. */
type Vitals = Readonly<Pick<Character, 'hpCurrent' | 'mpCurrent'>>

/**
 * 효과 반영 뒤 HP·MP — 상한은 문서의 class·level에서 파생하고, `now`에 활성인 잠력격발이면 기본 +100인
 * 유효 최대치다(D14, #249). cure·uncurse·teleport는 자원을 바꾸지 않는다.
 * 가산 뒤 상한으로 자르는 것은 오라클(`hpcur += n; if (hpcur > hpmax) hpcur = hpmax`)과 같다. 기준 HP가 이미
 * 상한을 넘는 경우(강등 직후 등)에는 회복이 HP를 상한까지 낮춘다. `base`가 등록 전투상태여도 두 값만 복사한다.
 */
function nextVitals(
  character: Character,
  base: Vitals,
  effect: SupportEffect,
  now: number,
): Vitals {
  const hpMax = resolveEffectiveHpMax(character, now)
  const { hpCurrent, mpCurrent } = base
  switch (effect.kind) {
    case 'heal':
      return { hpCurrent: clampVital(hpCurrent + effect.amount, hpMax), mpCurrent }
    case 'fullHeal':
      return { hpCurrent: hpMax, mpCurrent }
    case 'restore':
      return {
        hpCurrent: clampVital(hpCurrent + effect.amount, hpMax),
        mpCurrent: effect.manaRestored ? resolveEffectiveMpMax(character, now) : mpCurrent,
      }
    case 'cure':
    case 'uncurse':
    case 'teleport':
      return { hpCurrent, mpCurrent }
  }
}

/** 효과로 바뀌는 문서와 소지품 — `changed`는 저장 표시할 물건이다(저주해소만 비어 있지 않을 수 있다). */
interface AffectedState extends LiveCharacter {
  readonly changed: readonly ObjectInstance[]
}

/** 상태 해제 — cure는 해당 상태를, uncurse는 공포와 착용품 저주를 푼다(magic6.c:259-262). 나머지는 그대로다. */
function clearAfflictions(live: LiveCharacter, effect: SupportEffect): AffectedState {
  const { character, inventory } = live
  switch (effect.kind) {
    case 'cure':
      return { character: CURE_CLEARERS[effect.status](character), inventory, changed: [] }
    case 'uncurse':
      return { character: clearFear(character), ...uncurseEquipped(inventory) }
    default:
      return { character, inventory, changed: [] }
  }
}

/**
 * 지원 주문 효과 하나를 대상 플레이어에게 반영한다(스펙 §3.4 4단계). 시전자 본인이 대상일 때도 같은 함수를 쓴다.
 *
 * - **기준값(D14)**: 등록된 전투상태가 있으면 그 `hpCurrent`·`mpCurrent`, 없으면 라이브 문서 값이다. 전투 중
 *   HP의 진실은 전투상태라 문서만 바꾸면 다음 재조립(`toCarry`)에서 덮어써진다.
 * - **계산**: `nextVitals` 참조. cure는 `CURE_CLEARERS[status]`로 상태를 해제한다. uncurse는 공포와
 *   착용품 저주를 푼다(`clearAfflictions`).
 * - **쓰기 순서**: (전투상태 in-place 갱신) → `applyVitals`로 새 문서 → `liveRegistry.register` →
 *   `refreshCombatState`(플래그 재합성 — 개안술이면 PBLIND가 꺼진다, D15) → 저주가 풀린 물건마다
 *   `markObjectDirty` 1회 → (대상 ≠ 시전자) `markCharacterDirty` 1회 → `character:stats` 송신.
 * - **가변 carve-out**: 라이브 문서는 불변 갱신(새 객체)하지만 등록 전투상태의 `hpCurrent`·`mpCurrent`는 in-place로
 *   쓴다. 레지스트리가 그 참조를 보유하고 시전·전투 판정이 같은 객체를 갱신하는 구조(`magic/caster.ts` `toCaster`
 *   write-through 선례)와 같은 예외다. 바로 뒤의 `refreshCombatState`가 `toCarry`로 이 값을 이어받는다.
 * - **대상 = 시전자**: 마킹·stats 송신을 하지 않는다. 시전자 응답 단계가 1회 마킹과 `character:stats`를 맡는다.
 * - **격리(P5)**: stats 송신은 `isolateCall`로 감싼다. 송신기가 던져도 오류 로그 1건만 남기고 호출자의 남은
 *   단계(다른 대상 반영·대기시간·응답)가 계속된다.
 * - **라이브 미등록 대상**(시전 사이 이탈): 아무것도 쓰지 않고 로그만 남긴다. 던지지 않는다.
 * - **반환**: 반영했으면 true, 라이브 미등록이라 건너뛰었으면 false다. stats 송신 실패는 반영 여부와 무관하다.
 *   호출자는 true인 대상에게만 `magic:received`를 보낸다.
 */
export function applySupportEffect(
  deps: ApplySupportEffectDeps,
  targetId: string,
  effect: SupportEffect,
  now: number,
  casterId: string,
): boolean {
  const logError = safeLogError(deps.logger)
  const live = deps.liveRegistry.get(targetId)
  if (live === undefined) {
    logError({ targetId, casterId }, '지원 주문 대상이 라이브 상태에 없음 — 반영을 건너뛴다')
    return false
  }

  const state = deps.combatRegistry.get(targetId)
  const vitals = nextVitals(live.character, state ?? live.character, effect, now)
  if (state !== undefined) {
    // 가변 carve-out(JSDoc) — 등록 전투상태를 in-place로 갱신한다.
    state.hpCurrent = vitals.hpCurrent
    state.mpCurrent = vitals.mpCurrent
  }
  const { character: cleared, inventory, changed } = clearAfflictions(live, effect)
  const character = applyVitals(cleared, vitals)
  const nextLive = { ...live, character, inventory }
  deps.liveRegistry.register(nextLive)
  refreshCombatState(deps, nextLive, now)
  for (const doc of changed) deps.spellWorld.markObjectDirty(doc)

  if (targetId === casterId) return true
  deps.markCharacterDirty(targetId, character)
  isolateCall(
    logError,
    { targetId, casterId },
    '지원 주문 대상 stats 송신 실패 — 송신만 건너뛴다',
    () => deps.sendToCharacter(targetId, characterStatsEvent(character, now)),
  )
  return true
}
