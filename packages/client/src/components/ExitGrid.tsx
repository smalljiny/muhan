// 출구 버튼. 여덟 방위와 위·밑은 4열 3행의 정해진 자리에, 그 밖의 출구는 그 아래에 둔다.
// 없는 방위는 버튼이 아닌 흐린 칸이고 접근성 트리에서 빠져, 스크린 리더는 갈 수 있는 출구만 읽는다.
// 표시를 없앤 목록을 Safari가 목록으로 읽지 않을 수 있어 role을 적는다.
import styles from './ExitGrid.module.css'
import { exitKeys, exitLayout, type ExitCell } from './exitLayout'

export interface ExitGridProps {
  exits: readonly string[]
  /** 출구 이름을 가공 없이 넘긴다. */
  onMove: (direction: string) => void
  disabled?: boolean
}

export function ExitGrid({ exits, onMove, disabled }: ExitGridProps) {
  const { cells, others } = exitLayout(exits)
  const otherKeys = exitKeys(others)

  const exitButton = (name: string) => (
    <button type="button" className={styles.exit} disabled={disabled} onClick={() => onMove(name)}>
      {name}
    </button>
  )

  // 자리가 정해져 있어 키는 자리 번호다.
  const renderCell = (cell: ExitCell, index: number) =>
    cell.kind === 'exit' ? (
      <li key={index} className={styles.cell}>
        {exitButton(cell.name)}
      </li>
    ) : (
      <li key={index} className={styles.cell} aria-hidden="true">
        {cell.kind === 'none' && <span className={styles.none}>{cell.name}</span>}
      </li>
    )

  return (
    <ul role="list" aria-label="출구" className={styles.grid}>
      {cells.map(renderCell)}
      {others.map((name, index) => (
        <li key={otherKeys[index]} className={styles.other}>
          {exitButton(name)}
        </li>
      ))}
    </ul>
  )
}
