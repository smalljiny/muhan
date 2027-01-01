// 받은 편지의 마지막 편지 아래에 두는 `편지 지우기`와, 누르면 그 아래에 열리는 묻는 줄(mail-delete-button 스펙 §3.3).
// - 지운 편지는 되살릴 수 없으므로 `편지 지우기`는 줄만 열고, 줄의 `지우기`만 보낸다.
// - 보내는 것은 이 항목에 보인 편지의 id다. 묻는 글의 통수도 같은 배열에서 센다. 읽은 뒤에 온 편지는 지우지 않는다.
// - 줄이 열리거나 명령을 보내면 로그가 움직여 누르던 자리로 다른 버튼이 올 수 있다. 다른 편지 항목의 `지우기`일 수도
//   있어, 로그 하나가 가진 막음을 모든 편지 항목이 함께 쓴다. 키에 항목의 번호를 넣어 항목마다 다른 일로 본다.
// - 줄을 닫는 버튼은 사라지므로, 닫으면서 `편지 지우기`로 초점을 옮긴다. 로그는 초점을 따라 움직이지 않는다.
//   미연결이거나 글을 쓰는 중이면 `편지 지우기`가 disabled라 초점을 받지 못한다.
// - 줄의 상태는 편지 표의 밖에 있어, 여닫아도 편지를 다시 그리지 않는다.
import { useLayoutEffect, useRef, useState, type MouseEvent } from 'react'

import { TableButton, type TableButtonProps } from './LogTableParts'
import styles from './LogTableView.module.css'
import { isRepeatedClick, preventHeldEnter } from './pressOnce'
import type { StrayTapGuard } from './useStrayTapGuard'

const LABEL = '편지 지우기'

/** 로그가 편지 지우기에 주는 콜백. 편지 표를 메모하므로 참조가 바뀌지 않아야 한다. */
export interface MailDeletionCallbacks {
  /** 그 id의 편지를 지우라고 보낸다. 보냈으면 참이다. */
  onDeleteLetters: (letterIds: readonly string[]) => boolean
  /** 로그 안의 요소가 아래로 가려졌으면 다 보일 만큼만 로그를 내린다. */
  onReveal: (element: HTMLElement) => void
  /** 로그의 편지 항목들이 함께 쓰는 막음. 키에는 항목의 번호를 넣는다. */
  isStrayTap: StrayTapGuard
}

type ButtonState = Omit<TableButtonProps, 'onRun'>

interface MailDeletionProps extends ButtonState, MailDeletionCallbacks {
  /** 로그 항목의 번호. */
  seq: number
  /** 이 항목에 보인 모든 편지의 id. */
  letterIds: readonly string[]
}

interface AskLineProps extends ButtonState, Pick<MailDeletionCallbacks, 'onReveal'> {
  count: number
  onDelete: (event: MouseEvent) => void
  onCancel: (event: MouseEvent) => void
}

function askText(count: number): string {
  const letters = count === 1 ? '이 편지를' : `위의 편지 ${String(count)}통을`
  return `${letters} 지울까요? 되살릴 수 없습니다.`
}

/** 묻는 줄. 열릴 때 한 번 로그에 보여 달라고 한다. */
function AskLine({ count, onDelete, onCancel, onReveal, ...button }: AskLineProps) {
  const lineRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (lineRef.current !== null) onReveal(lineRef.current)
  }, [onReveal])
  return (
    <div ref={lineRef} role="group" aria-label={LABEL} className={styles.ask}>
      <span className={styles.askText}>{askText(count)}</span>{' '}
      <TableButton
        {...button}
        className={styles.action}
        onPress={onDelete}
        onKeyDown={preventHeldEnter}
      >
        지우기
      </TableButton>{' '}
      {/* 보내는 것이 없어 다른 방이나 지난 항목, 미연결에서도 누를 수 있다. */}
      <TableButton
        here
        latest
        disabled={false}
        className={styles.action}
        onPress={onCancel}
        onKeyDown={preventHeldEnter}
      >
        그만두기
      </TableButton>
    </div>
  )
}

export function MailDeletion({
  seq,
  letterIds,
  onDeleteLetters,
  onReveal,
  isStrayTap,
  ...button
}: MailDeletionProps) {
  const [open, setOpen] = useState(false)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const close = () => {
    setOpen(false)
    buttonRef.current?.focus({ preventScroll: true })
  }
  return (
    <div className={styles.deletion}>
      <div className={styles.deletionButton}>
        <TableButton
          {...button}
          ref={buttonRef}
          className={styles.action}
          expanded={open}
          onPress={(event) => {
            if (!isStrayTap(event, `${String(seq)}:ask`)) setOpen(true)
          }}
          onKeyDown={preventHeldEnter}
        >
          {LABEL}
        </TableButton>
      </div>
      {open && (
        <AskLine
          {...button}
          count={letterIds.length}
          onReveal={onReveal}
          onDelete={(event) => {
            // 명령을 보내는 다른 표 버튼처럼, 로그가 내려간 뒤 이 자리로 와 떨어진 이어 누른 click은 버린다.
            // 버리는 누름도 막는 시간을 늘리게 막음을 먼저 부른다.
            if (isStrayTap(event, `${String(seq)}:delete`) || isRepeatedClick(event)) return
            if (onDeleteLetters(letterIds)) close()
          }}
          onCancel={(event) => {
            if (!isStrayTap(event, `${String(seq)}:cancel`)) close()
          }}
        />
      )}
    </div>
  )
}
