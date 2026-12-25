import { ALIGNMENT_MAX, ALIGNMENT_MIN } from 'shared'

/**
 * 처치 성향 적립 — 현재 성향에 델타를 더한 뒤 상한·하한으로 자른다.
 *
 * 원본 순서(creature.c:305-309): `ply->alignment -= crt->alignment/5`로 먼저 더하고, 이어서
 * `> 1000 → 1000`, `< -1000 → -1000`. 델타 계산(`-trunc(몬스터 성향/5)`)은 `combat/deathDistribution.ts`가
 * 하고, 이 함수는 누적·클램프만 한다. 음수 0(-0)이 나오지 않게 `0 +`로 정규화한다
 * (`deathDistribution.ts`의 `0 - x` 관례).
 */
export function applyAlignmentDelta(current: number, delta: number): number {
  return 0 + Math.min(ALIGNMENT_MAX, Math.max(ALIGNMENT_MIN, current + delta))
}
