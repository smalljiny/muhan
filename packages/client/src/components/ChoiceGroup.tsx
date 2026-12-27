// 하나를 고르는 라디오 묶음. 라디오는 칸 뒤에 숨기고 칸 전체를 누른다.
import { useId } from 'react'

import styles from './CharacterCreate.module.css'

export interface ChoiceGroupProps<Code extends number> {
  label: string
  choices: readonly { readonly code: Code; readonly name: string }[]
  value: Code | null
  /** 고르는 것마다 이름 아래에 적는 설명. */
  notes?: Readonly<Record<Code, string>>
  onChange: (code: Code) => void
}

export function ChoiceGroup<Code extends number>({
  label,
  choices,
  value,
  notes,
  onChange,
}: ChoiceGroupProps<Code>) {
  const id = useId()
  return (
    <fieldset className={styles.field}>
      <legend className={styles.legend}>{label}</legend>
      <div className={notes === undefined ? styles.choices : styles.notedChoices}>
        {choices.map(({ code, name }) => (
          <label key={code} className={styles.choice}>
            <input
              type="radio"
              className={styles.radio}
              name={id}
              checked={code === value}
              aria-labelledby={`${id}-${code}`}
              aria-describedby={notes && `${id}-${code}-note`}
              onChange={() => onChange(code)}
            />
            <span id={`${id}-${code}`}>{name}</span>
            {notes && (
              <span id={`${id}-${code}-note`} className={styles.note}>
                {notes[code]}
              </span>
            )}
          </label>
        ))}
      </div>
    </fieldset>
  )
}
