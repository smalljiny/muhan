// 사람이나 패거리의 목록을 읽기만 하는 표(group-family-log-tables 스펙 §3.2). 누를 것이 없어 줄은 버튼이 아니고 초점도 받지 않는다.
// - 이벤트만 받는다. 방을 옮겨도 다시 그리거나 흐려지지 않는다.
// - 이름은 남이 정한 글이라 칸마다 다른 요소에 React 텍스트 노드로만 그린다.
import { Fragment, memo, type CSSProperties } from 'react'

import type { PeopleTableEvent } from './logTable'
import { TableFrame } from './LogTableParts'
import styles from './LogTableView.module.css'
import { peopleTable } from './peopleTable'

interface PeopleLogTableProps {
  event: PeopleTableEvent
}

export const PeopleLogTable = memo(function PeopleLogTable({ event }: PeopleLogTableProps) {
  const { title, note, rows, footer } = peopleTable(event)
  // 줄마다 칸의 수가 같다.
  const columns = { '--cells': rows[0]?.cells.length } as CSSProperties
  return (
    <TableFrame type={event.type} title={title} note={<span className={styles.note}>{note}</span>}>
      <ul role="list" className={`${styles.rows} ${styles.people}`} style={columns}>
        {rows.map(({ name, cells }, index) => (
          // 이름이 가려진 사람이 여럿일 수 있고 받은 목록은 바뀌지 않는다.
          <li key={index} className={`${styles.item} ${styles.person}`}>
            <span className={styles.name}>{name}</span>
            {cells.map((cell, column) => (
              <Fragment key={column}>
                {' '}
                <span className={styles.cell}>{cell}</span>
              </Fragment>
            ))}
          </li>
        ))}
      </ul>
      {footer.length > 0 && (
        <div className={styles.footer}>
          {footer.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      )}
    </TableFrame>
  )
})
