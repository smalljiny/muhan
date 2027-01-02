// 능력치 다섯을 정해진 점수 안에서 올리고 내리는 칸. 종족 보정은 보이기만 하고 정한 값에 넣지 않는다.
import { useId } from 'react'
import { applyRaceModifiers } from 'shared/protocol'

import styles from './CharacterCreate.module.css'
import {
  canLower,
  canRaise,
  changeStat,
  remainingPoints,
  type CharacterDraft,
  type StatIndex,
} from './characterDraft'
import { ABILITY_LABELS } from './StatsPanel'

const STAT_INDEXES: readonly StatIndex[] = [0, 1, 2, 3, 4]

interface StepButtonProps {
  label: string
  sign: string
  /** 더 바꿀 수 없으면 참이다. 막 누른 버튼이 초점을 잃지 않게 disabled로 막지 않는다. */
  off: boolean
  valueId: string
  onStep: () => void
}

function StepButton({ label, sign, off, valueId, onStep }: StepButtonProps) {
  return (
    <button
      type="button"
      className={styles.step}
      aria-label={label}
      aria-describedby={valueId}
      aria-disabled={off || undefined}
      // 빠르게 이어서 누르는 버튼이라 이어진 click을 막지 않는다.
      onClick={() => {
        if (!off) onStep()
      }}
    >
      {sign}
    </button>
  )
}

export interface StatPickerProps extends Pick<CharacterDraft, 'stats' | 'race'> {
  onChange: (stats: CharacterDraft['stats']) => void
}

export function StatPicker({ stats, race, onChange }: StatPickerProps) {
  const id = useId()
  const adjusted = race === null ? stats : applyRaceModifiers(stats, race)
  return (
    <fieldset className={styles.field}>
      <legend className={styles.legend}>능력치</legend>
      <p role="status" className={styles.points}>
        남은 점수 {remainingPoints(stats)}
      </p>
      {STAT_INDEXES.map((index) => {
        const label = ABILITY_LABELS[index]
        const valueId = `${id}-${index}`
        return (
          <div key={index} className={styles.stat}>
            <span className={styles.statName}>{label}</span>
            <span className={styles.stepper}>
              <StepButton
                label={`${label} 내리기`}
                sign="-"
                off={!canLower(stats, index)}
                valueId={valueId}
                onStep={() => onChange(changeStat(stats, index, -1))}
              />
              <output aria-label={`${label} 정한 값`} className={styles.statValue}>
                <span id={valueId}>{stats[index]}</span>
              </output>
              <StepButton
                label={`${label} 올리기`}
                sign="+"
                off={!canRaise(stats, index)}
                valueId={valueId}
                onStep={() => onChange(changeStat(stats, index, 1))}
              />
            </span>
            <span className={styles.adjusted}>보정 후 {adjusted[index]}</span>
          </div>
        )
      })}
    </fieldset>
  )
}
