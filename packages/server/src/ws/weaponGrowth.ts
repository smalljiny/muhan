import type { Character } from 'shared'
import { BARE_HAND_INDEX, proficiencyPercentOf } from '../combat/buildStatContext.js'
import type { CombatRegistry } from '../combat/combatRegistry.js'
import type { ResolveContext } from '../combat/resolveAttack.js'
import { growWeaponProficiency, type WeaponIndex } from '../combat/weaponProficiency.js'
import type { LiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../world/markCharacterDirty.js'
import { isolateCall, safeLogError, type IsolateLogger } from './isolate.js'

/**
 * 무기 숙련 성장 확정 — 타격이 알린 성장량을 라이브 문서에 바로 더한다.
 *
 * 누적값은 문서에만 있다. 뒤이은 사망 보상·되쓰기·도망·시전·임무는 라이브 문서를 다시 읽고 자기 필드만 얹으므로
 * 여기서 등록한 값이 남는다. 라운드 되쓰기는 hp·mp가 바뀐 사람만 다루므로 저장 표시도 여기서 한다.
 */

/** 타격 해석이 부르는 성장 통지 — `ResolveContext`의 seam과 같은 타입이다. */
export type GrowWeaponProficiency = NonNullable<ResolveContext['growWeaponProficiency']>

export interface WeaponGrowthDeps {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get' | 'register'>
  readonly combatRegistry: Pick<CombatRegistry, 'get'>
  readonly markCharacterDirty: MarkCharacterDirty
  readonly logger: IsolateLogger
}

/**
 * 등록된 전투상태의 환산값을 **같은 객체**에 대입한다. 진행 중인 라운드가 그 객체를 쥐고 있어 새 객체로 바꾸면
 * 다음 타격이 옛 값을 읽는다. THAC0는 원본처럼 다시 계산하지 않는다.
 */
function syncCombatProficiency(
  combatRegistry: WeaponGrowthDeps['combatRegistry'],
  character: Character,
  index: WeaponIndex,
): void {
  const combat = combatRegistry.get(character._id)
  if (combat === undefined) return
  const percent = proficiencyPercentOf(character, index)
  if (combat.weapon?.proficiencyIndex === index) combat.weapon.proficiency = percent
  if (index === BARE_HAND_INDEX) combat.bareHandProficiency = percent
}

/**
 * 성장 확정 함수를 만든다. 내부 상태가 없어 공격 명령과 전투 tick이 각각 만들어도 된다.
 *
 * 조회·계산·등록 중 하나가 던지면 라이브가 바뀌지 않았으므로 거기서 끝낸다. 전투상태 대입이 던져도 저장 표시는
 * 한다. 예외는 한 건씩 기록하고 삼켜 라운드를 끊지 않는다. 라이브 엔트리가 없으면 기록 없이 끝낸다.
 */
export function createWeaponGrowth(deps: WeaponGrowthDeps): GrowWeaponProficiency {
  const { liveRegistry, combatRegistry, markCharacterDirty } = deps
  const logError = safeLogError(deps.logger)

  return (characterId, index, amount) => {
    const isolateStep = (step: string, work: () => void): boolean =>
      isolateCall(logError, { step, characterId }, `무기 숙련 성장 단계 실패(${step})`, work)

    // 안쪽 단계는 스스로 격리돼 던지지 않는다. 바깥 격리에 걸리는 것은 조회와 계산뿐이다.
    isolateStep('grow', () => {
      const live = liveRegistry.get(characterId)
      if (live === undefined) return
      const character = growWeaponProficiency(live.character, index, amount)
      if (!isolateStep('register', () => liveRegistry.register({ ...live, character }))) return
      isolateStep('syncCombatProficiency', () =>
        syncCombatProficiency(combatRegistry, character, index),
      )
      isolateStep('markCharacterDirty', () => markCharacterDirty(characterId, character))
    })
  }
}
