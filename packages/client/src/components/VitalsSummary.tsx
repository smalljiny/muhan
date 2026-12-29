// 좁은 화면의 머리글 아래에 늘 보이는 체력과 도력. 자세한 값은 나 패널에 있다.
import type { StatsState } from '../transport/wsClient'
import { HEALTH_TIER_COLOR, healthTierOf } from './healthTier'
import styles from './VitalsSummary.module.css'

interface VitalProps {
  label: string
  current: number
  max: number
  color: string
}

/** 막대를 채우는 비율. 최대치가 0이면 비운다. */
function fillWidth(current: number, max: number): string {
  if (max <= 0) return '0%'
  return `${Math.min(100, Math.max(0, (current / max) * 100))}%`
}

function Vital({ label, current, max, color }: VitalProps) {
  return (
    <div className={styles.vital}>
      <span>
        {label} <b style={{ color }}>{current}</b>/{max}
      </span>
      {max > 0 && (
        <meter className="visually-hidden" min={0} max={max} value={current} aria-label={label} />
      )}
      <span className={styles.bar} aria-hidden="true">
        <span
          data-fill
          className={styles.fill}
          style={{ width: fillWidth(current, max), background: color }}
        />
      </span>
    </div>
  )
}

export interface VitalsSummaryProps {
  stats: StatsState | null
  /** 화면 전체를 덮는 것에 가려져 있는지. */
  inert?: boolean
}

export function VitalsSummary({ stats, inert = false }: VitalsSummaryProps) {
  if (stats === null) return null
  const { hpCurrent, hpMax, mpCurrent, mpMax } = stats
  const hpColor = HEALTH_TIER_COLOR[healthTierOf(hpCurrent, hpMax)]
  return (
    <div role="group" aria-label="체력과 도력" className={styles.summary} inert={inert}>
      <Vital label="체력" current={hpCurrent} max={hpMax} color={hpColor} />
      <Vital label="도력" current={mpCurrent} max={mpMax} color="var(--color-magic)" />
    </div>
  )
}
