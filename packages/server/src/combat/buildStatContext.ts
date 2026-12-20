import type { EffectiveStatContext } from 'shared'
import { projectEquipStats } from '../items/equipStats.js'
import { pairObjects } from '../items/objectPairing.js'
import type { LiveCharacter } from '../world/liveCharacterRegistry.js'
import { F_ISSET, PPROTE } from '../world/hexFlags.js'
import { effectiveStatFromFlags } from './selfBuffModifiers.js'

/**
 * 라이브 캐릭터 → `EffectiveStatContext` 조립 — 전투 조립(`assemblePlayerCombatState`)과 소지
 * 판정(`items/carryState`)이 같은 힘·클래스·레벨을 쓰도록 둔 단일 출처다.
 *
 * 스펙 §3.2는 `buildStatContext(live)`로 적었지만 PPROTE 판정에 P-flag hex가 필요해 `flags` 인자를
 * 더한다. 합성 주체는 연결 계층의 `composeCharacterFlags(character, now)`다(이 함수는 시각을 읽지 않는다).
 *
 * ## 자기 강화 기술 비트에서 가산을 고른다 (class-self-buff-skills D3)
 *
 * 힘·민첩은 base에 flags의 자기 강화 기술 비트(PPOWER·PHASTE) 가산을 더한 값이다
 * (`effectiveStatFromFlags`). 비트가 없으면 base가 곧 effective다. 근거는
 * `assemblePlayerCombatState.ts` 헤더 D1.
 *
 * ## 무기 숙련도 0 고정 (D2)
 *
 * 숙련도 영속 필드가 없어 `weaponProficiency`는 `UNPERSISTED_PROFICIENCY`(0)다. 같은 상수를 전투
 * 무기 서술자도 쓴다 — 두 자리가 함께 움직여야 하므로 상수를 이 모듈에서 내보낸다.
 *
 * 순수 함수다 — 입력을 변형하지 않고 새 객체를 반환한다.
 */

/** D2 divergence의 단일 출처 — 무기 숙련도 영속 필드가 없어 싣는 값이다. */
export const UNPERSISTED_PROFICIENCY = 0

/**
 * @param live 라이브 캐릭터 엔트리(캐릭터 문서 + 소유 아이템 인스턴스).
 * @param flags P-flag hex 스냅샷(PPROTE 판정·자기 강화 기술 가산용).
 */
export function buildStatContext(live: LiveCharacter, flags: string): EffectiveStatContext {
  const { character } = live
  const equipContribution = projectEquipStats(pairObjects(live.inventory), UNPERSISTED_PROFICIENCY)
  return {
    // spread를 **맨 앞**에 둔다 — 장비 기여가 나중에 능력치 필드로 넓어져도 아래 명시 필드를
    // 조용히 덮어쓰지 못한다(명시가 항상 이긴다).
    ...equipContribution,
    // 오라클 능력치 튜플 순서: strength0·dexterity1·constitution2·intelligence3·piety4.
    effectiveStrength: effectiveStatFromFlags(character.stats[0], 'strength', flags),
    effectiveDexterity: effectiveStatFromFlags(character.stats[1], 'dexterity', flags),
    protection: F_ISSET(flags, PPROTE),
    characterClass: character.class,
    level: character.level,
  }
}
