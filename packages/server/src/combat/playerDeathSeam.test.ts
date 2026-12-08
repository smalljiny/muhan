import { describe, it, expectTypeOf } from 'vitest'
import type { CreatureInstance, RoomNode } from 'shared'
import type { FirePlayerDeath } from './playerDeathSeam.js'
import type { ResolveContext } from './resolveAttack.js'
import type { PlayerCombatState } from './playerState.js'

/**
 * FirePlayerDeath 단일 출처 — 타입 계약만 고정한다(런타임 동작 없음).
 *
 * `killer` 전달의 런타임 고정은 `combatTick.killer.test.ts`(클로저가 4번째 인자로 행동 몬스터를 넘긴다)와
 * `ws/assembleDeathSeams.killerScope.test.ts`(seam이 죽인 몬스터에서만 지운다)가 맡는다.
 */
describe('FirePlayerDeath — 4인자 시그니처 단일 출처', () => {
  it('ResolveContext의 3인자 seam 자리에 그대로 넘길 수 있다(공격 핸들러·health-pulse)', () => {
    expectTypeOf<FirePlayerDeath>().toMatchTypeOf<ResolveContext['firePlayerDeath']>()
  })

  it('4번째 인자 killer는 선택 CreatureInstance다', () => {
    expectTypeOf<FirePlayerDeath>().parameters.toEqualTypeOf<
      [dead: PlayerCombatState, room: RoomNode, now: number, killer?: CreatureInstance]
    >()
    expectTypeOf<FirePlayerDeath>().returns.toEqualTypeOf<void>()
  })
})
