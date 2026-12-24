// 처음 생긴 일의 안내 줄. 원본에 없는 글이라 게임의 글이 쓰지 않는 분류 이름과 색으로 구분한다.
// 메모한다. 새 이벤트가 덧붙어도 이미 그린 줄을 다시 그리지 않는다.
import { memo } from 'react'

import styles from './GameLog.module.css'

export interface TipRowProps {
  text: string
}

export const TipRow = memo(function TipRow({ text }: TipRowProps) {
  return (
    <li className={`${styles.row} ${styles.tip}`}>
      <span className={styles.label}>도움</span> <code className={styles.text}>{text}</code>
    </li>
  )
})
