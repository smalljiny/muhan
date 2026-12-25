// 클라이언트가 로그에 더한 알림 줄. 서버 이벤트의 `알림` 줄과 모양이 같다.
// 메모한다. 새 이벤트가 덧붙어도 이미 그린 줄을 다시 그리지 않는다.
import { memo } from 'react'

import styles from './GameLog.module.css'

export interface NoticeRowProps {
  text: string
}

export const NoticeRow = memo(function NoticeRow({ text }: NoticeRowProps) {
  return (
    <li className={`${styles.row} ${styles.notice}`}>
      <span className={styles.label}>알림</span> <code className={styles.text}>{text}</code>
    </li>
  )
})
