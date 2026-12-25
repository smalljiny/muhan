// 올려 읽는 동안 온 새 글의 수를 알리고, 누르면 맨 아래로 가는 버튼.
// 새 줄은 로그가 이미 읽으므로 개수를 따로 읽지 않게 라이브 영역으로 두지 않는다.
import { useLayoutEffect, useRef } from 'react'

import styles from './GameLog.module.css'

/** 이보다 많으면 `99+`로 적는다. */
const MAX_COUNT = 99

interface NewLinesButtonProps {
  readonly count: number
  readonly onPress: () => void
  /** 초점이 있는 채로 사라진다. 참조가 바뀌지 않아야 한다. */
  readonly onGone: () => void
}

export function NewLinesButton({ count, onPress, onGone }: NewLinesButtonProps) {
  const ref = useRef<HTMLButtonElement>(null)
  // 누르거나 스크롤하거나 채널을 꺼서 사라질 때 초점이 문서로 떨어지지 않게, DOM에서 빠지기 전에 옮긴다.
  useLayoutEffect(() => {
    const button = ref.current
    return () => {
      if (button !== null && document.activeElement === button) onGone()
    }
  }, [onGone])
  return (
    <button ref={ref} type="button" className={styles.newLines} onClick={onPress}>
      {`새 글 ${count > MAX_COUNT ? `${MAX_COUNT}+` : `${count}개`} · 맨 아래로`}
    </button>
  )
}
