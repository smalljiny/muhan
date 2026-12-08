import type { CreatureInstance, RoomNode } from 'shared'
import type { PlayerCombatState } from './playerState.js'

/**
 * playerDeathSeam — 플레이어 사망 seam의 4인자 시그니처 단일 출처(#197 스펙 §3.4·D7b).
 *
 * `killer`는 플레이어를 죽인 몬스터다. 사망 seam은 `killer`가 있으면 **그 몬스터 하나**의 적 목록과 원장에서만
 * 사망자 항목을 짝으로 지우고(오라클 `creature.c:400-413` `die()` → `del_enm_crt`), 없으면(DoT 사망) 어느
 * 몬스터에서도 지우지 않는다(#197 D7).
 *
 * 이 타입을 쓰는 곳은 둘이다: `CombatTickDeps.firePlayerDeath`(tick의 라운드 클로저가 이번 라운드 몬스터를
 * `killer`로 넘긴다)와 `DeathSeams.firePlayerDeath`(`ws/assembleDeathSeams.ts`가 구현한다). 시그니처를 두 곳에
 * 복사하지 않는 이유는 `DeathSeams` 헤더와 같다 — 인자 적은 함수는 인자 많은 함수 타입에 할당되므로, 사본은
 * 새 인자를 조용히 무시한 채 타입 체크를 통과한다.
 *
 * `ResolveContext['firePlayerDeath']`(3인자)는 바꾸지 않는다. `killer`가 선택 인자라 이 타입은 3인자 seam 자리에
 * 그대로 들어가므로(`playerDeathSeam.test.ts`가 고정), `killer`를 모르는 공격 핸들러·health-pulse는 이 seam을
 * 그대로 넘기고 `killer` 없이 부른다. `resolveAttack`·`crtSpell`도 3인자로 부르며, `killer`는 그 호출을 감싸는
 * `combatTick` 클로저만 채운다.
 */
export type FirePlayerDeath = (
  dead: PlayerCombatState,
  room: RoomNode,
  now: number,
  killer?: CreatureInstance,
) => void
