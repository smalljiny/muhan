// 좁은 화면의 머리글 아래에 늘 보이는 체력과 도력. 자세한 값은 나 패널에 있다.
import { useId } from 'react'

import type { StatsState } from '../transport/wsClient'
import { HEALTH_TIER_COLOR, healthTierOf } from './healthTier'
import styles from './VitalsSummary.module.css'

/** 지금 값이 아닌 숫자와 막대의 색. */
const STALE_COLOR = 'var(--color-button-disabled-text)'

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
  /** 연결이 끊긴 뒤 새 값을 받지 못했는지. */
  stale?: boolean
  /** 화면 전체를 덮는 것에 가려져 있는지. */
  inert?: boolean
}

export function VitalsSummary({ stats, stale = false, inert = false }: VitalsSummaryProps) {
  const staleNoteId = useId()
  if (stats === null) return null
  const { hpCurrent, hpMax, mpCurrent, mpMax } = stats
  const hpColor = stale ? STALE_COLOR : HEALTH_TIER_COLOR[healthTierOf(hpCurrent, hpMax)]
  const mpColor = stale ? STALE_COLOR : 'var(--color-magic)'
  return (
    <div
      role="group"
      aria-label="체력과 도력"
      aria-describedby={stale ? staleNoteId : undefined}
      className={stale ? `${styles.summary} ${styles.stale}` : styles.summary}
      inert={inert}
    >
      <Vital label="체력" current={hpCurrent} max={hpMax} color={hpColor} />
      <Vital label="도력" current={mpCurrent} max={mpMax} color={mpColor} />
      {stale && (
        <span id={staleNoteId} className="visually-hidden">
          연결이 끊겨 지금 값이 아닙니다
        </span>
      )}
    </div>
  )
}
