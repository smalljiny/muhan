// 20칸 막대. 값은 meter가 전하고 칸은 장식이라 접근성 트리에서 뺀다. meter는 화면에서만 숨긴다.
import type { CSSProperties } from 'react'

import styles from './Meter20.module.css'

const CELL_COUNT = 20
const CELLS = Array.from({ length: CELL_COUNT }, (_, index) => index)

/** 채울 칸 수. 조금이라도 남으면 한 칸 이상이고, 가득 찼을 때만 20칸이다. */
export function filledCells(current: number, max: number): number {
  if (max <= 0 || current <= 0) return 0
  if (current >= max) return CELL_COUNT
  return Math.min(CELL_COUNT - 1, Math.ceil((current * CELL_COUNT) / max))
}

export interface Meter20Props {
  label: string
  current: number
  max: number
  /** 채운 칸의 색. 토큰을 가리키는 `var(…)`다. */
  color: string
}

export function Meter20({ label, current, max, color }: Meter20Props) {
  const filled = filledCells(current, max)
  const barStyle = { '--meter-color': color } as CSSProperties
  return (
    <>
      <meter className="visually-hidden" min={0} max={max} value={current} aria-label={label} />
      <span className={styles.bar} style={barStyle} aria-hidden="true">
        {CELLS.map((index) => (
          <span key={index} className={styles.cell} data-filled={index < filled} />
        ))}
      </span>
    </>
  )
}
