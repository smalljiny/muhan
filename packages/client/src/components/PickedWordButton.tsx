// 터치 화면에서 입력줄 대신 고른 말을 보이고, 누르면 물리는 버튼. 이어 누른 click은 여기서 세지 않고, 휴대폰의 연속 탭은
// 탭마다 detail이 1이라 SuggestionBar가 누른 자리와 때로 가린다.
import type { MouseEvent } from 'react'

import { isRepeatedClick } from './pressOnce'
import styles from './PickedWordButton.module.css'
import type { FocusHandlers } from './useFocusKeeper'

export interface PickedWordButtonProps {
  /** 앞뒤 공백을 뗀 글. */
  text: string
  onPress: (event: MouseEvent) => void
  focusHandlers?: FocusHandlers | undefined
}

export function PickedWordButton({ text, onPress, focusHandlers }: PickedWordButtonProps) {
  return (
    <button
      {...focusHandlers}
      type="button"
      className={styles.picked}
      aria-label={`${text} 지우기`}
      onClick={(event) => {
        if (!isRepeatedClick(event)) onPress(event)
      }}
    >
      <span className={styles.text}>{text}</span>
      <span>✕</span>
    </button>
  )
}
