// 로그의 보기 탭. 안 본 이야기가 있으면 `대화` 탭에 점을 둔다.
// - 수를 적으면 탭이 넓어져 폭 320px에서 새 글 버튼의 자리가 없다. 수는 접근성 이름에 적는다.
// - 라이브 영역으로 알리지 않는다. 이야기가 올 때마다 읽던 것을 끊지 않고, 탭에 가면 이름으로 읽힌다.
import styles from './GameLog.module.css'
import type { LogTab } from './logCategory'

const TABS: readonly { readonly id: LogTab; readonly label: string }[] = [
  { id: 'all', label: '전체' },
  { id: 'combat', label: '전투' },
  { id: 'chat', label: '대화' },
]

interface LogTabsProps {
  readonly tab: LogTab
  /** 안 본 이야기의 수. */
  readonly unseenTells: number
  readonly onSelect: (tab: LogTab) => void
}

export function LogTabs({ tab, unseenTells, onSelect }: LogTabsProps) {
  return (
    <div className={styles.tabs} role="group" aria-label="보기">
      {TABS.map(({ id, label }) => {
        const marked = id === 'chat' && unseenTells > 0
        return (
          <button
            key={id}
            type="button"
            className={styles.tab}
            aria-pressed={id === tab}
            aria-label={marked ? `${label}, 안 본 이야기 ${unseenTells}개` : undefined}
            onClick={() => onSelect(id)}
          >
            {label}
            {marked && <span className={styles.unseen} aria-hidden="true" />}
          </button>
        )
      })}
    </div>
  )
}
