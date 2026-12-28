// 로그 안의 표가 함께 쓰는 조각 — 표의 테두리와 머리, 명령을 보내는 버튼.
import { useId, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'

import type { LogTableEvent } from './logTable'
import styles from './LogTableView.module.css'
import { isRepeatedClick, preventHeldEnter } from './pressOnce'
import { useTabIndex } from './tabbable'

export interface TableButtonProps {
  /** 지금 방에서 받은 표인지. 아니면 버튼이 듣지 않는다. 설정 표는 방 대신 지금 값을 아는지를 넘긴다. */
  here: boolean
  /** 지금 방에서 받은 가장 최근 표인지. 이때만 Tab으로 간다. 설정 표는 방 대신 지금 값을 아는지를 본다. */
  latest: boolean
  /** 고른 글을 친 것처럼 보낸다. 메모가 유지되게 참조가 바뀌지 않아야 한다. */
  onRun: (text: string) => void
  /** 미연결이거나 글을 쓰는 중인지. */
  disabled: boolean
}

interface TableButtonShellProps extends Omit<TableButtonProps, 'onRun'> {
  className: string | undefined
  /** 보이는 글만으로 모자랄 때의 접근 이름. */
  label?: string
  /** 눌린 상태로 알릴 값. 고르는 버튼이 아니면 없다. */
  pressed?: boolean
  /** 듣는 표에서만 부른다. */
  onPress: (event: MouseEvent) => void
  onKeyDown?: (event: KeyboardEvent) => void
  children: ReactNode
}

/** 표의 버튼. 듣지 않는 표에서는 초점을 잃지 않게 disabled 대신 aria-disabled로 알린다. */
export function TableButton({
  className,
  label,
  here,
  latest,
  disabled,
  pressed,
  onPress,
  onKeyDown,
  children,
}: TableButtonShellProps) {
  const tabIndex = useTabIndex(latest)
  return (
    <button
      type="button"
      className={className}
      tabIndex={tabIndex}
      aria-label={label}
      aria-pressed={pressed}
      aria-disabled={here ? undefined : true}
      disabled={disabled}
      onClick={here ? onPress : undefined}
      onKeyDown={onKeyDown}
    >
      {children}
    </button>
  )
}

interface CommandButtonProps extends TableButtonProps {
  command: string
  className: string | undefined
  label?: string
  children: ReactNode
}

/** 명령을 보내는 버튼. */
export function CommandButton({ command, onRun, ...button }: CommandButtonProps) {
  // 이어서 누른 click은 보내지 않는다. 앞 누름으로 로그가 내려간 뒤 그 자리로 온 버튼에 떨어지거나, 켠 설정을
  // 도로 끌 수 있다.
  function press(event: MouseEvent): void {
    if (!isRepeatedClick(event)) onRun(command)
  }
  return <TableButton {...button} onPress={press} onKeyDown={preventHeldEnter} />
}

interface TableSectionProps {
  title: string
  /** 머리의 덧붙이는 말. */
  note: ReactNode
  children: ReactNode
}

/** 표의 테두리와 머리. 제목이 구역의 이름이다. */
export function TableSection({ title, note, children }: TableSectionProps) {
  const titleId = useId()
  return (
    <section className={styles.table} aria-labelledby={titleId}>
      <div className={styles.head}>
        <h3 id={titleId} className={styles.title}>
          {title}
        </h3>{' '}
        {note}
      </div>
      {children}
    </section>
  )
}

interface TableFrameProps extends TableSectionProps {
  type: LogTableEvent['type']
}

/** 표 하나로 된 로그 항목. */
export function TableFrame({ type, ...section }: TableFrameProps) {
  return (
    <li data-event-type={type}>
      <TableSection {...section} />
    </li>
  )
}
