// 남은 체력의 비율을 색 단계로 바꾸고, 단계를 체력 색 변수(tokens.css)로 잇는다.
import type { HpBarTier } from 'shared/protocol'

export const HEALTH_TIER_COLOR: Readonly<Record<HpBarTier, string>> = {
  cyan: 'var(--health-cyan)',
  green: 'var(--health-green)',
  yellow: 'var(--health-yellow)',
  magenta: 'var(--health-magenta)',
  red: 'var(--health-red)',
}

/** 비율이 80%, 60%, 40%, 20%를 넘는지로 단계를 고른다. 정확히 경계이면 아래 단계다. */
export function healthTierOf(current: number, max: number): HpBarTier {
  if (max <= 0) return 'red'
  // current / max > n / 5를 정수 곱셈으로 견준다.
  const scaled = current * 5
  if (scaled > max * 4) return 'cyan'
  if (scaled > max * 3) return 'green'
  if (scaled > max * 2) return 'yellow'
  if (scaled > max) return 'magenta'
  return 'red'
}
