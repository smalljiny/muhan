// 로그의 명령 줄 — 분류 이름 자리에 `>`를, 문장 자리에 친 글을 그린다.
// - `>`는 장식이라 스크린 리더에는 숨기고, 화면에 보이지 않는 글 `명령`으로 이벤트 줄과 구분하게 한다.
// - 친 글은 React 텍스트 노드로만 그리고 공백을 접지 않는다.
// - 메모한다. 새 이벤트가 덧붙어도 이미 그린 명령 줄을 다시 그리지 않는다.
// - data-command는 테스트가 명령 줄을 찾는 표지다.
import { memo } from 'react'

import styles from './GameLog.module.css'

export interface CommandRowProps {
  text: string
}

// 렌더마다 새 객체를 만들지 않게 모듈 상수로 둔다.
const PRESERVE_WHITESPACE = { whiteSpace: 'pre-wrap' } as const

export const CommandRow = memo(function CommandRow({ text }: CommandRowProps) {
  return (
    <li className={`${styles.row} ${styles.command}`} data-command="">
      <span className={styles.label}>
        <span aria-hidden="true">{'>'}</span>
        <span className="visually-hidden">명령</span>
      </span>{' '}
      <code className={styles.text} style={PRESERVE_WHITESPACE}>
        {text}
      </code>
    </li>
  )
})
