// 받은 편지의 표(web-client-letter-table 스펙 §3). 이벤트 하나가 로그 항목 하나고, 그 안에 편지마다 구역을 둔다.
// 마지막 편지 구역의 밖에는 이 항목의 편지를 지우는 MailDeletion을 하나 둔다.
// 이름과 본문은 남이 쓴 글이라 저마다 다른 요소에 React 텍스트 노드로만 그린다.
import { memo } from 'react'

import { letterTable, type MailLettersEvent } from './logTable'
import { CommandButton, TableSection, type TableButtonProps } from './LogTableParts'
import styles from './LogTableView.module.css'
import { MailDeletion, type MailDeletionCallbacks } from './MailDeletion'

interface MailLogTableProps extends TableButtonProps, MailDeletionCallbacks {
  /** 로그 항목의 번호. */
  seq: number
  event: MailLettersEvent
}

export const MailLogTable = memo(function MailLogTable({
  seq,
  event,
  onDeleteLetters,
  onReveal,
  isStrayTap,
  ...button
}: MailLogTableProps) {
  const { here, latest, disabled } = button
  return (
    <li data-event-type={event.type}>
      {event.letters.map((letter, index) => {
        const { title, note, lines, reply } = letterTable(letter)
        return (
          // 같은 사람이 같은 때에 보낸 편지가 여럿일 수 있고 받은 편지는 바뀌지 않는다.
          <TableSection
            key={index}
            title={title}
            note={<span className={styles.note}>{note}</span>}
          >
            <p className={styles.body}>{lines.join('\n')}</p>
            {reply && (
              <div className={styles.actions}>
                <CommandButton
                  {...button}
                  command={reply.command}
                  label={reply.label}
                  className={styles.action}
                  // 보내면 로그가 바닥으로 내려가, 이어 두드린 탭이 아래 항목의 `지우기`에 떨어질 수 있다.
                  isStray={(press) => isStrayTap(press, `${String(seq)}:reply:${String(index)}`)}
                >
                  답장 쓰기
                </CommandButton>
              </div>
            )}
          </TableSection>
        )
      })}
      <MailDeletion
        seq={seq}
        letterIds={event.letters.map(({ id }) => id)}
        here={here}
        latest={latest}
        disabled={disabled}
        onDeleteLetters={onDeleteLetters}
        onReveal={onReveal}
        isStrayTap={isStrayTap}
      />
    </li>
  )
})
