import type { Character } from 'shared'
import { minRollRng } from '../../combat/dice.testutil.js'
import { setup, type AttackHarness, type SetupOptions } from './attack.testutil.js'
import { createCastHandler } from './cast.js'
import { makeSpellWorld } from './spellWorld.testutil.js'

/**
 * cast 핸들러 테스트 공용 하네스(test-only) — `cast.test.ts`(공격 경로)와 `castSupport.test.ts`(지원 경로)가
 * 함께 쓴다. `vi.mock`은 각 테스트 파일이 선언한다(호이스팅이 그 파일 모듈 그래프에 적용된다) — attack
 * `setup`이 `composeCharacterFlags` 호출 계수를 비우므로 두 파일 모두 같은 부분 mock을 둔다.
 */

/**
 * 시전 하네스의 기본 벽시계(epoch 초) — 2026-12-06T03:00:00Z = Asia/Seoul 2026-12-06 12:00.
 * KST 정오라 ±하루 경계에서 멀어, 같은 날·전날 `lastReset`을 시·일 단위로 안전하게 만들 수 있다.
 */
export const WALL_NOW = Date.UTC(2026, 11, 6, 3, 0, 0) / 1000

/** 시전 하네스 옵션 — attack 하네스 옵션에 일일 판정용 벽시계 seam을 더한다. */
export type CastSetupOptions = SetupOptions & {
  /** epoch 초 벽시계. 미지정이면 `WALL_NOW` 고정값을 돌려준다. */
  readonly wallClockSec?: () => number
}

/** 시전 하네스 — attack 하네스와 같고 핸들러만 시전 핸들러다. */
export type CastHarness = Omit<AttackHarness, 'handler'> & {
  readonly handler: ReturnType<typeof createCastHandler>
}

/**
 * attack 하네스를 그대로 조립하고 핸들러만 시전 핸들러로 바꾼다. 시전자 시드는 `casterFactory()`로 만들고,
 * 기본 rng는 최소 굴림이다(spell_fail 통과·주사위 최소). `options`가 시드·rng·벽시계를 덮어쓸 수 있다.
 */
export function castSetupFor(
  casterFactory: () => Character,
  options: CastSetupOptions = {},
): CastHarness {
  const { wallClockSec = (): number => WALL_NOW, ...attackOptions } = options
  const harness = setup({ character: casterFactory(), rng: minRollRng, ...attackOptions })
  const spellWorld = makeSpellWorld([harness.room])
  return { ...harness, handler: createCastHandler({ ...harness.deps, spellWorld, wallClockSec }) }
}
