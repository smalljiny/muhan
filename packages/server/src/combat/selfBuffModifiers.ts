import {
  SELF_BUFF_RULES,
  SELF_BUFF_SKILLS,
  effectiveStat,
  selfBuffStatModifiers as statModifiersOf,
  type SelfBuffSkill,
  type StatKey,
  type StatModifier,
} from 'shared'
import { F_ISSET, PHASTE, PPRAYD, PPOWER, PSLAYE, PMEDIT } from '../world/hexFlags.js'

/**
 * selfBuffModifiers — 자기 강화 기술 비트(P-flag hex)에서 능력치·THAC0 가산을 고른다
 * (class-self-buff-skills D3·D5·D13, §3.4 flags 경로).
 *
 * 시각을 읽지 않는 전투 조립 경로(`buildStatContext`·`toPlayerCombatState`)는 `now`가 없어
 * `isSelfBuffActive`를 부를 수 없다. 대신 연결 계층이 `composeCharacterFlags(character, now)`로
 * 합성한 hex에서 비트를 읽는다 — 비트는 `projectBuffFlags`가 활성 기술마다 세운다.
 *
 * 가산 값은 shared `SELF_BUFF_RULES`가 단일 출처다. 이 모듈은 기술 ↔ 비트 매핑만 소유한다(비트
 * 번호는 server `hexFlags.ts` 소유라 shared 규칙 표에 둘 수 없다). `magic/`을 import하지 않는다 —
 * `buffEffects.ts`가 이 모듈의 `SELF_BUFF_FLAG`를 import하므로 반대 방향이 생기면 순환이다.
 */

/** 기술 → P-flag 비트(mtype.h:364·367·397-399). `projectBuffFlags`와 이 모듈이 함께 읽는 단일 출처. */
export const SELF_BUFF_FLAG: Readonly<Record<SelfBuffSkill, number>> = {
  haste: PHASTE,
  pray: PPRAYD,
  power: PPOWER,
  accurate: PSLAYE,
  meditate: PMEDIT,
}

/** flags에 비트가 선 기술을 `SELF_BUFF_SKILLS` 순서로 돌려준다. */
export function selfBuffSkillsFromFlags(flags: string): SelfBuffSkill[] {
  return SELF_BUFF_SKILLS.filter((skill) => F_ISSET(flags, SELF_BUFF_FLAG[skill]))
}

/** flags의 활성 기술 능력치 가산 모디파이어(shared `selfBuffStatModifiers`에 위임). */
export function selfBuffStatModifiersFromFlags(flags: string): readonly StatModifier[] {
  return statModifiersOf(selfBuffSkillsFromFlags(flags))
}

/**
 * flags의 활성 기술 THAC0 가산 합(살기충전 −3). `computeThaco` 클램프 **뒤에** 더한다 — 원본은
 * `compute_thaco`가 끝난 `ply_ptr->thaco`에서 3을 뺀다(command9.c:357, D5).
 */
export function selfBuffThacoDelta(flags: string): number {
  return selfBuffSkillsFromFlags(flags).reduce(
    (sum, skill) => sum + (SELF_BUFF_RULES[skill].thacoDelta ?? 0),
    0,
  )
}

/** base 능력치에 flags의 활성 기술 가산 중 `stat`에 해당하는 것만 더한다. */
export function effectiveStatFromFlags(base: number, stat: StatKey, flags: string): number {
  return effectiveStat(
    base,
    selfBuffStatModifiersFromFlags(flags).filter((modifier) => modifier.stat === stat),
  )
}
