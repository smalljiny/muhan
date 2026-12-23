import type { Character } from 'shared'
import { BARE_HAND_INDEX, proficiencyPercentOf } from './buildStatContext.js'
import type { PlayerCombatState } from './playerState.js'

/**
 * 등록된 전투상태의 숙련 환산값과 영역을 문서에 맞춘다 — 전투상태를 다시 조립하지 않는 경로(도망·경험치 흡수·처치 임무
 * 보상)가 쓴다.
 *
 * 다시 조립하면 THAC0까지 바뀌므로 등록된 **같은 객체**에 숙련 값만 대입한다. 원본도 `lower_prof` 뒤에
 * `compute_thaco`를 부르지 않는다. THAC0는 다음 재조립 때 바뀐다.
 */
export function syncProficiency(state: PlayerCombatState, character: Character): void {
  const { weapon } = state
  if (weapon?.proficiencyIndex !== undefined) {
    weapon.proficiency = proficiencyPercentOf(character, weapon.proficiencyIndex)
  }
  state.bareHandProficiency = proficiencyPercentOf(character, BARE_HAND_INDEX)
  state.realm = character.realm
}
