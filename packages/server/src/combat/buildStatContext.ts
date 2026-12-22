import type { Character, EffectiveStatContext } from 'shared'
import { findWieldedPair, projectEquipStats } from '../items/equipStats.js'
import { pairObjects } from '../items/objectPairing.js'
import type { LiveCharacter } from '../world/liveCharacterRegistry.js'
import { F_ISSET, PPROTE } from '../world/hexFlags.js'
import { effectiveStatFromFlags } from './selfBuffModifiers.js'
import {
  profic,
  weaponIndexOf,
  weaponProficiencyOf,
  type WeaponIndex,
} from './weaponProficiency.js'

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
 * ## 무기 숙련
 *
 * `weaponProficiency`는 든 무기 종류의 환산값(%)이고, 맨손이면 봉의 환산값이다(player.c:1057-1061).
 * 전투 무기 서술자는 이 값을 그대로 받아 명중과 피해가 같은 무기의 숙련을 쓴다.
 *
 * 순수 함수다 — 입력을 변형하지 않고 새 객체를 반환한다.
 */

/** 맨손이 쓰는 숙련 칸 — 봉(원본 BLUNT). */
export const BARE_HAND_INDEX: WeaponIndex = 2

/** 캐릭터의 숙련 한 칸을 직업별 환산값(%)으로 읽는다. */
export function proficiencyPercentOf(character: Character, index: WeaponIndex): number {
  return profic(character.class, weaponProficiencyOf(character)[index])
}

/**
 * @param live 라이브 캐릭터 엔트리(캐릭터 문서 + 소유 아이템 인스턴스).
 * @param flags P-flag hex 스냅샷(PPROTE 판정·자기 강화 기술 가산용).
 */
export function buildStatContext(live: LiveCharacter, flags: string): EffectiveStatContext {
  const { character } = live
  const paired = pairObjects(live.inventory)
  const wield = findWieldedPair(paired)
  const index = wield === undefined ? BARE_HAND_INDEX : weaponIndexOf(wield.template.type)
  const equipContribution = projectEquipStats(paired, proficiencyPercentOf(character, index))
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
