// 공격이 맞은 대상의 체력 막대. 원본(creature.c:909-926)처럼 `=`만 단계 색으로 칠하고, 대괄호는 줄의 색을 따른다.
// 스크린 리더에는 기호 17개 대신 남은 칸 수를 이름 하나로 알린다.
import { HP_BAR_CELLS_MAX, type HealthBar as HealthBarValue } from 'shared/protocol'

import styles from './HealthBar.module.css'
import { healthBarParts } from './healthBarParts'
import { HEALTH_TIER_COLOR } from './healthTier'

export interface HealthBarProps {
  bar: HealthBarValue
}

export function HealthBar({ bar: { cells, tier } }: HealthBarProps) {
  const { filled, empty } = healthBarParts(cells)
  return (
    <span
      role="img"
      aria-label={`남은 체력 ${HP_BAR_CELLS_MAX}칸 중 ${cells}칸`}
      className={styles.bar}
    >
      [<span style={{ color: HEALTH_TIER_COLOR[tier] }}>{filled}</span>
      {empty}]
    </span>
  )
}
