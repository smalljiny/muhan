import type { SpawnRng } from './randomSpawn.js'
import type { CreatureRng } from './creatureFactory.js'
import type { AutonomicRng } from './autonomic.js'

/**
 * 월드 확률 seam 팩토리 — 오라클 `mrand(a, b)` 하나로 월드 런타임의 확률 seam(스폰·생성·자율·은신)을 만든다.
 *
 * seam별 오라클 매핑(spec §3.2):
 *
 * | seam           | 메서드            | 오라클                                         |
 * |----------------|-------------------|------------------------------------------------|
 * | `SpawnRng`     | `roll100()`       | `mrand(1,100)` (update_random traffic 게이트)  |
 * |                | `pickIndex(len)`  | `mrand(0,9)` (random[] 슬롯) → `(0, len-1)`    |
 * |                | `groupSize(max)`  | `mrand(1, n)`                                  |
 * | `CreatureRng`  | `(baseGold)`      | `mrand(gold/10, gold)` (C 정수 나눗셈 → trunc) |
 * | `AutonomicRng` | `(max)`           | `mrand(1,100)` (scavenge 15%·wander traffic%)  |
 * | `StealthRng`   | `()`              | `mrand(1,100)` (move 은신 유지 command2.c:475,  |
 * |                |                   | hide 성공 굴림 command5.c:782)                 |
 *
 * 분포 충실도: 오라클 `mrand`의 결과 범위 `[a, b]`(양끝 포함)와 각 게이트의 임계만 보존한다. 범위 안의
 * 미세한 불균등은 libc `rand()`의 모듈로 편향에서 오며 플랫폼마다 달라 재현 기준이 없으므로, 범위 안은
 * 주입된 `mrand`의 분포(균등 정수)를 그대로 쓴다(spec §1.2·§4 "분포 충실도").
 *
 * 의존 방향: `world/`는 `combat/`을 import하지 않는다. 그래서 `mrand` 타입을 여기서 `WorldMrand`로 따로
 * 정의한다. `combat/dice.ts`의 `CombatRng`와 구조적으로 같으므로 boot(`index.ts`)가 `defaultCombatRng`를
 * 그대로 넘길 수 있다.
 *
 * 순수성: 팩토리는 생성 시 `mrand`를 호출하지 않고, 각 seam은 호출마다 `mrand`를 정확히 한 번 호출해
 * 그 결과를 가공 없이 돌려준다.
 */

/** 오라클 `mrand(min, max)` — `[min, max]` 양끝 포함 정수 굴림. `combat/`의 `CombatRng`와 구조적으로 같다. */
export type WorldMrand = (min: number, max: number) => number

/** 은신 굴림 seam — 오라클 `mrand(1,100)`(hide 성공·move 은신 유지). 호출마다 정확히 한 번 굴린다. */
export type StealthRng = () => number

/** `mrand`로 은신 굴림 seam을 만든다. 생성 시에는 `mrand`를 부르지 않는다. */
export function createStealthRng(mrand: WorldMrand): StealthRng {
  return () => mrand(1, 100)
}

/** `createWorldRngs`가 만드는 월드 확률 seam 묶음. */
export interface WorldRngs {
  /** random 스폰 traffic 게이트·슬롯 선택·그룹 크기 굴림. */
  readonly spawnRng: SpawnRng
  /** 스폰 금화 랜덤화 굴림. 호출 여부는 `materialize`가 정한다. */
  readonly creatureRng: CreatureRng
  /** scavenge 15%·wander-out traffic% 굴림. */
  readonly autonomicRng: AutonomicRng
  /** hide 성공·move 은신 유지 굴림. 호출 여부는 `world/stealth.ts`가 정한다. */
  readonly stealthRng: StealthRng
}

/** `mrand` 하나로 §3.2 매핑대로 `SpawnRng`·`CreatureRng`·`AutonomicRng`·`StealthRng`를 만든다. */
export function createWorldRngs(mrand: WorldMrand): WorldRngs {
  return {
    spawnRng: {
      roll100: () => mrand(1, 100),
      pickIndex: (len) => mrand(0, len - 1),
      groupSize: (max) => mrand(1, max),
    },
    creatureRng: (baseGold) => mrand(Math.trunc(baseGold / 10), baseGold),
    autonomicRng: (max) => mrand(1, max),
    stealthRng: createStealthRng(mrand),
  }
}
