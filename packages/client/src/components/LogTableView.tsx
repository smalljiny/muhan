// 로그 안의 표 — 품목, 글 목록, 글(web-client-log-tables 스펙 §3.2~§3.4). 표의 글은 logTable이 정하고, 여기서는
// 그리고 누른 것을 알린다.
// - 표마다 따로 메모하고 바뀌는 값은 쓰는 표에만 넘긴다. 가진 돈은 때마다 바뀌므로 품목 표만 받는다.
// - 버튼은 가장 최근 표의 것만 Tab으로 간다. 앞선 표가 쌓여도 입력줄까지 가는 길이 길어지지 않게 하고, 누를 수는
//   있게 둔다.
// - 이름, 제목, 올린이, 본문은 남이 쓴 글이라 저마다 다른 요소에 React 텍스트 노드로만 그린다.
import { memo, useId, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'

import type { LogTableItem } from './gameLogRows'
import {
  boardArticleTable,
  boardListingTable,
  shopTable,
  type BoardArticleEvent,
  type BoardListingEvent,
  type LogTableEvent,
  type ShopListEvent,
} from './logTable'
import styles from './LogTableView.module.css'

interface TableButtonProps {
  /** 가장 최근 표인지. */
  latest: boolean
  /** 고른 글을 친 것처럼 보낸다. 메모가 유지되게 참조가 바뀌지 않아야 한다. */
  onRun: (text: string) => void
  disabled: boolean
}

/** 모든 표에 공통으로 넘기는 값. */
export interface LogTableViewContext extends Omit<TableButtonProps, 'latest'> {
  gold: number | null
}

interface CommandButtonProps extends TableButtonProps {
  command: string
  className: string | undefined
  children: ReactNode
}

function CommandButton({
  command,
  className,
  latest,
  onRun,
  disabled,
  children,
}: CommandButtonProps) {
  // 이어서 누른 click(2 이상)은 앞 누름으로 로그가 내려간 뒤 그 자리로 온 버튼에 떨어질 수 있어 보내지 않는다.
  function press(event: MouseEvent): void {
    if (event.detail <= 1) onRun(command)
  }
  // 누른 뒤에도 초점이 남으므로, Enter를 누르고 있으면 브라우저가 click을 거듭 낸다.
  function holdRepeat(event: KeyboardEvent): void {
    if (event.repeat && event.key === 'Enter') event.preventDefault()
  }
  return (
    <button
      type="button"
      className={className}
      tabIndex={latest ? undefined : -1}
      disabled={disabled}
      onClick={press}
      onKeyDown={holdRepeat}
    >
      {children}
    </button>
  )
}

function Actions({ commands, ...button }: TableButtonProps & { commands: readonly string[] }) {
  return (
    <div className={styles.actions}>
      {commands.map((command) => (
        <CommandButton key={command} {...button} command={command} className={styles.action}>
          {command}
        </CommandButton>
      ))}
    </div>
  )
}

interface TableFrameProps {
  type: LogTableEvent['type']
  title: string
  /** 머리의 덧붙이는 말. */
  note: ReactNode
  children: ReactNode
}

function TableFrame({ type, title, note, children }: TableFrameProps) {
  const titleId = useId()
  return (
    <li data-event-type={type}>
      <section className={styles.table} aria-labelledby={titleId}>
        <div className={styles.head}>
          <h3 id={titleId} className={styles.title}>
            {title}
          </h3>{' '}
          {note}
        </div>
        {children}
      </section>
    </li>
  )
}

const rowClass = (faded: boolean) => (faded ? `${styles.row} ${styles.faded}` : styles.row)

interface ShopLogTableProps {
  event: ShopListEvent
  gold: number | null
}

const ShopLogTable = memo(function ShopLogTable({ event, gold }: ShopLogTableProps) {
  const { title, note, rows } = shopTable(event, gold)
  return (
    <TableFrame
      type={event.type}
      title={title}
      // 가진 돈이 바뀔 때마다 로그의 라이브 영역이 다시 읽지 않게 한다.
      note={
        <span className={styles.note} aria-live="off">
          {note}
        </span>
      }
    >
      <ul role="list" className={`${styles.rows} ${styles.shop}`}>
        {rows.map(({ name, price, affordable }, index) => (
          // 이름과 값이 같은 상품이 여럿일 수 있고 받은 목록은 바뀌지 않는다.
          <li key={index} className={styles.item}>
            <div className={rowClass(!affordable)}>
              <span className={styles.name}>{name}</span>{' '}
              <span className={styles.price}>{price}</span>
            </div>
          </li>
        ))}
      </ul>
    </TableFrame>
  )
})

interface BoardListingLogTableProps extends TableButtonProps {
  event: BoardListingEvent
}

const BoardListingLogTable = memo(function BoardListingLogTable({
  event,
  ...button
}: BoardListingLogTableProps) {
  const { title, note, rows, actions } = boardListingTable(event)
  return (
    <TableFrame type={event.type} title={title} note={<span className={styles.note}>{note}</span>}>
      <ul role="list" className={`${styles.rows} ${styles.listing}`}>
        {rows.map(({ name, meta, author, deleted, command }, index) => (
          <li key={index} className={styles.item}>
            <CommandButton {...button} command={command} className={rowClass(deleted)}>
              <span className={styles.name}>{name}</span>{' '}
              <span className={styles.meta}>{meta}</span>{' '}
              <span className={styles.author}>{author}</span>
            </CommandButton>
          </li>
        ))}
      </ul>
      <Actions {...button} commands={actions} />
    </TableFrame>
  )
})

interface BoardArticleLogTableProps extends TableButtonProps {
  event: BoardArticleEvent
  nextNumber: number | null
}

const BoardArticleLogTable = memo(function BoardArticleLogTable({
  event,
  nextNumber,
  ...button
}: BoardArticleLogTableProps) {
  const { title, note, lines, actions } = boardArticleTable(event, nextNumber)
  return (
    <TableFrame type={event.type} title={title} note={<span className={styles.note}>{note}</span>}>
      <p className={styles.body}>{lines.join('\n')}</p>
      <Actions {...button} commands={actions} />
    </TableFrame>
  )
})

export interface LogTableViewProps extends LogTableViewContext {
  item: LogTableItem
}

/** 표 항목 하나. 항목은 이벤트마다 새 객체라 메모하지 않고, 표마다 필요한 값만 풀어 넘긴다. */
export function LogTableView({ item, gold, onRun, disabled }: LogTableViewProps) {
  const { event, latest, nextNumber } = item
  const button = { latest, onRun, disabled }
  switch (event.type) {
    case 'shop:list':
      return <ShopLogTable event={event} gold={gold} />
    case 'board:listing':
      return <BoardListingLogTable event={event} {...button} />
    case 'board:article':
      return <BoardArticleLogTable event={event} nextNumber={nextNumber} {...button} />
  }
}
