import type { Character } from 'shared'
import { minRollRng } from '../../combat/dice.testutil.js'
import { setup, type AttackHarness, type SetupOptions } from './attack.testutil.js'
import { createCastHandler } from './cast.js'

/**
 * cast 핸들러 테스트 공용 하네스(test-only) — `cast.test.ts`(공격 경로)와 `castSupport.test.ts`(지원 경로)가
 * 함께 쓴다. `vi.mock`은 각 테스트 파일이 선언한다(호이스팅이 그 파일 모듈 그래프에 적용된다) — attack
 * `setup`이 `composeCharacterFlags` 호출 계수를 비우므로 두 파일 모두 같은 부분 mock을 둔다.
 */

/** 시전 하네스 — attack 하네스와 같고 핸들러만 시전 핸들러다. */
export type CastHarness = Omit<AttackHarness, 'handler'> & {
  readonly handler: ReturnType<typeof createCastHandler>
}

/**
 * attack 하네스를 그대로 조립하고 핸들러만 시전 핸들러로 바꾼다. 시전자 시드는 `casterFactory()`로 만들고,
 * 기본 rng는 최소 굴림이다(spell_fail 통과·주사위 최소). `options`가 시드·rng를 덮어쓸 수 있다.
 */
export function castSetupFor(
  casterFactory: () => Character,
  options: SetupOptions = {},
): CastHarness {
  const harness = setup({ character: casterFactory(), rng: minRollRng, ...options })
  return { ...harness, handler: createCastHandler(harness.deps) }
}
