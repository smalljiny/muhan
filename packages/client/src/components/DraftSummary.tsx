// 고른 내용과 그 직업의 칭호. 다 정했으면 시작 버튼을, 아니면 남은 칸을 보인다.
import { useId } from 'react'
import { withJosa } from 'shared/naming'
import { classLabel, titleSteps } from 'shared/protocol'

import { AwaitingButton } from './AwaitingButton'
import styles from './CharacterCreate.module.css'
import { chosenNames, missingFields, type CharacterDraft } from './characterDraft'

function ClassTitles({ classCode }: { classCode: number }) {
  const headingId = useId()
  return (
    <div className={styles.titles}>
      <p id={headingId} className={styles.legend}>
        {classLabel(classCode)}의 칭호
      </p>
      <ol role="list" aria-labelledby={headingId} className={styles.titleSteps}>
        {titleSteps(classCode).map(({ title, level }) => (
          <li key={level}>
            {title} <span className={styles.level}>Lv.{level}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}

export interface DraftSummaryProps {
  draft: CharacterDraft
  /** 답을 기다리거나 보낼 수 없는 연결이다. */
  blocked: boolean
  onStart: () => void
}

export function DraftSummary({ draft, blocked, onStart }: DraftSummaryProps) {
  const headingId = useId()
  const missing = missingFields(draft)
  const name = draft.name.trim()
  return (
    <aside aria-labelledby={headingId} className={styles.summary}>
      <h3 id={headingId}>고른 내용</h3>
      {name !== '' && <p className={styles.chosenName}>{name}</p>}
      <dl className={styles.chosen}>
        {chosenNames(draft).map((field) => (
          <div key={field.label} className={styles.chosenRow}>
            <dt>{field.label}</dt>
            <dd>{field.name ?? '-'}</dd>
          </div>
        ))}
      </dl>
      {draft.class !== null && <ClassTitles classCode={draft.class} />}
      {missing.length > 0 ? (
        <p className={styles.missing}>{withJosa(missing.join(', '), '을/를')} 정해 주세요.</p>
      ) : (
        <AwaitingButton className={styles.start} awaiting={blocked} onPress={onStart}>
          이 캐릭터로 시작
        </AwaitingButton>
      )}
    </aside>
  )
}
