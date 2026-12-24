// 로그 안의 설정 표(web-client-options-table 스펙 §3.3). 줄을 누르면 바로 켜고 끄며, 도망수치만 이름을 입력줄에 채운다.
// - 값은 받을 때의 것이 아니라 지금 값이다. 옛 값을 보고 누르면 켜고 끄기를 번갈아 하는 명령이 바라는 것과 반대가 된다.
// - 지금 값을 모르면(다른 캐릭터로 들어온 뒤) 받을 때의 값을 보이고 듣지 않는다. 설정은 방에 붙어 있지 않아 다른 방에서
//   받은 표도 듣는다.
import { memo } from 'react'

import type { OptionsState } from '../transport/optionsState'
import { optionsTable, type CharacterOptionsEvent, type OptionsTableRow } from './logTable'
import { CommandButton, TableButton, TableFrame, type TableButtonProps } from './LogTableParts'
import styles from './LogTableView.module.css'

interface OptionsLogTableProps extends Omit<TableButtonProps, 'here'> {
  event: CharacterOptionsEvent
  /** 지금의 설정. 모르면 null이다. */
  options: OptionsState | null
  /** 입력줄에 부름말을 채운다. 메모가 유지되게 참조가 바뀌지 않아야 한다. */
  onFill: (callWord: string) => void
  /** 글을 쓰는 중인지. 채우기만 하는 줄은 이때만 못 쓴다. */
  composing: boolean
}

interface OptionRowProps
  extends TableButtonProps, Pick<OptionsLogTableProps, 'onFill' | 'composing'> {
  row: OptionsTableRow
}

function OptionRow({ row, onFill, composing, ...button }: OptionRowProps) {
  const { name, description, value, on, action } = row
  const cells = (
    <>
      <span className={styles.name}>{name}</span>{' '}
      <span className={styles.description}>{description}</span>{' '}
      {/* 값이 바뀔 때마다 로그의 라이브 영역이 다시 읽지 않게 한다. 바뀐 것은 로그의 줄이 읽힌다. */}
      <span className={`${styles.value} ${on ? styles.on : styles.off}`} aria-live="off">
        {value}
      </span>
    </>
  )
  if (action.kind === 'run') {
    return (
      <CommandButton {...button} command={action.command} className={styles.row}>
        {cells}
      </CommandButton>
    )
  }
  const { here, latest } = button
  return (
    <TableButton
      className={styles.row}
      here={here}
      latest={latest}
      disabled={composing}
      onPress={() => onFill(action.callWord)}
    >
      {cells}
    </TableButton>
  )
}

export const OptionsLogTable = memo(function OptionsLogTable({
  event,
  options,
  latest,
  ...button
}: OptionsLogTableProps) {
  const { title, note, rows } = optionsTable(options ?? event)
  const here = options !== null
  return (
    <TableFrame type={event.type} title={title} note={<span className={styles.note}>{note}</span>}>
      <ul role="list" className={`${styles.rows} ${styles.options}`}>
        {rows.map((row) => (
          <li key={row.name} className={styles.item}>
            <OptionRow {...button} row={row} here={here} latest={here && latest} />
          </li>
        ))}
      </ul>
    </TableFrame>
  )
})
