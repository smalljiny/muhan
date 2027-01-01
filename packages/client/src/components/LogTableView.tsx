// 로그 안의 표 — 품목, 글 목록, 글(web-client-log-tables 스펙 §3.2~§3.4). 표의 글은 logTable이 정하고, 여기서는
// 그리고 누른 것을 알린다. 설정 표는 OptionsLogTable이, 편지는 MailLogTable이,
// 그룹원과 패거리는 PeopleLogTable이 그린다.
// - 표마다 따로 메모하고 바뀌는 값은 쓰는 표에만 넘긴다. 가진 돈은 때마다 바뀌므로 품목 표만 받고, 고른 상품은 그
//   상품이 있는 표만 받는다. 지금의 설정은 설정 표만 받는다.
// - 글 목록과 글, 편지의 버튼은 명령을 보내고, 품목의 줄은 고른 상품을 알리기만 한다. 그래서 품목의 줄은 미연결이어도 쓴다.
// - 편지를 지우는 콜백과 이어 누름의 막음은 편지 표에만 넘긴다. 글로 보내는 다른 버튼과 달리 편지의 id로 보내고, 먼저 묻는다(MailDeletion).
// - 다른 방에서 받은 표의 버튼은 듣지 않는다. 지금 방의 다른 상점이나 게시판에 작용하고, 편지는 우체국에서만
//   쓰기 때문이다. 초점을 둔 채 방을 옮겨도 초점을 잃지 않게 disabled 대신 aria-disabled로 알린다
//   (docs/specs/transport-shell.md 「로그 안의 표」).
// - 버튼은 지금 방에서 받은 가장 최근 표의 것만 Tab으로 간다. 앞선 표가 쌓여도 입력줄까지 가는 길이 길어지지 않게
//   하고, 지금 방의 앞선 표는 누를 수 있게 둔다.
// - 설정 표에는 방 규칙이 없다. 다른 방에서 받았어도 듣고, 방과 상관없이 가장 최근 표에만 Tab으로 간다.
// - 그룹원과 패거리 표에는 누를 것이 없어 이벤트만 넘긴다.
// - 이름, 제목, 올린이, 본문은 남이 쓴 글이라 저마다 다른 요소에 React 텍스트 노드로만 그린다.
import { memo, useMemo } from 'react'

import { productCall } from '../commandLine/commandText'
import type { OptionsState } from '../transport/optionsState'
import type { LogTableItem } from './gameLogRows'
import {
  boardArticleTable,
  boardListingTable,
  shopTable,
  type BoardArticleEvent,
  type BoardListingEvent,
  type PickedProduct,
  type ShopListEvent,
  type ShopTableRow,
} from './logTable'
import { CommandButton, TableButton, TableFrame, type TableButtonProps } from './LogTableParts'
import styles from './LogTableView.module.css'
import type { MailDeletionCallbacks } from './MailDeletion'
import { MailLogTable } from './MailLogTable'
import { OptionsLogTable } from './OptionsLogTable'
import { PeopleLogTable } from './PeopleLogTable'

/** 모든 표에 공통으로 넘기는 값. */
export interface LogTableViewContext
  extends Omit<TableButtonProps, 'here' | 'latest'>, MailDeletionCallbacks {
  gold: number | null
  /** 글을 쓰는 중인지. 품목의 줄은 이때만 못 쓴다. */
  composing: boolean
  picked: PickedProduct | null
  /** 품목의 줄을 누른 것을 알린다. 메모가 유지되게 참조가 바뀌지 않아야 한다. */
  onPick: (product: PickedProduct) => void
  /** 지금의 설정. 모르면 null이다. */
  options: OptionsState | null
  /** onRun과 같되 로그를 내리지 않는다. 메모가 유지되게 참조가 바뀌지 않아야 한다. */
  onRunInPlace: (text: string) => void
  /** 입력줄에 부름말을 채운다. 메모가 유지되게 참조가 바뀌지 않아야 한다. */
  onFill: (callWord: string) => void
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

const rowClass = (faded: boolean) => (faded ? `${styles.row} ${styles.faded}` : styles.row)

interface ProductRowProps {
  row: ShopTableRow
  here: boolean
  latest: boolean
  picked: boolean
  /** 부를 수 없는 상품이면 null이다. */
  onPick: (() => void) | null
  disabled: boolean
}

function ProductRow({ row, here, latest, picked, onPick, disabled }: ProductRowProps) {
  return (
    <TableButton
      className={rowClass(!row.affordable)}
      here={here}
      latest={latest}
      // 부를 수 없는 상품은 고를 수 없으므로 눌림도 알리지 않는다.
      pressed={onPick === null ? undefined : picked}
      disabled={disabled || onPick === null}
      onPress={() => onPick?.()}
    >
      <span className={styles.name}>{row.name}</span>{' '}
      {row.kind !== null && (
        <>
          <span className={styles.meta}>{row.kind}</span>{' '}
        </>
      )}
      <span className={styles.price}>{row.price}</span>
    </TableButton>
  )
}

interface ShopLogTableProps {
  seq: number
  event: ShopListEvent
  gold: number | null
  here: boolean
  latest: boolean
  /** 이 표에서 고른 줄. */
  pickedIndex: number | null
  onPick: (product: PickedProduct) => void
  disabled: boolean
}

const ShopLogTable = memo(function ShopLogTable({
  seq,
  event,
  gold,
  here,
  latest,
  pickedIndex,
  onPick,
  disabled,
}: ShopLogTableProps) {
  const { title, note, rows } = shopTable(event, gold)
  const calls = useMemo(() => {
    const names = event.items.map(({ name }) => name)
    return names.map((_name, index) => productCall(names, index))
  }, [event])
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
        {rows.map((row, index) => {
          const call = calls[index] ?? null
          return (
            // 이름과 값이 같은 상품이 여럿일 수 있고 받은 목록은 바뀌지 않는다.
            <li key={index} className={styles.item}>
              <ProductRow
                row={row}
                here={here}
                latest={latest}
                picked={index === pickedIndex}
                onPick={call && (() => onPick({ seq, index, ...call }))}
                disabled={disabled}
              />
            </li>
          )
        })}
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
export function LogTableView({
  item,
  gold,
  composing,
  picked,
  onPick,
  options,
  onRun,
  onRunInPlace,
  onFill,
  onDeleteLetters,
  onReveal,
  isStrayTap,
  disabled,
}: LogTableViewProps) {
  const { seq, event, here, latest, nextNumber } = item
  const button = { here, latest, onRun, disabled }
  switch (event.type) {
    case 'shop:list':
      return (
        <ShopLogTable
          seq={seq}
          event={event}
          gold={gold}
          here={here}
          latest={latest}
          pickedIndex={picked?.seq === seq ? picked.index : null}
          onPick={onPick}
          disabled={composing}
        />
      )
    case 'board:listing':
      return <BoardListingLogTable event={event} {...button} />
    case 'board:article':
      return <BoardArticleLogTable event={event} nextNumber={nextNumber} {...button} />
    case 'mail:letters':
      return (
        <MailLogTable
          seq={seq}
          event={event}
          {...button}
          onDeleteLetters={onDeleteLetters}
          onReveal={onReveal}
          isStrayTap={isStrayTap}
        />
      )
    case 'group:members':
    case 'family:listing':
    case 'family:composing':
      return <PeopleLogTable event={event} />
    case 'character:options':
      return (
        <OptionsLogTable
          event={event}
          options={options}
          latest={latest}
          onRun={onRunInPlace}
          onFill={onFill}
          disabled={disabled}
          composing={composing}
        />
      )
  }
}
