// 이름이 다 보이지 않을 때 방 패널을 여는 추천 줄의 버튼. 명령을 보내지 않으므로 미연결이어도 누른다.
// 싸우다 패널이 화면을 덮지 않게, 다른 것을 두드리던 자리로 왔거나 줄이 저절로 바뀐 직후의 누름은 막는다. 누른 자리와
// 때는 줄 전체에서 세므로 SuggestionBar가 가드로 넘긴다. 열린 패널에 이어 떨어진 누름은 usePanelSheet가 막는다.
import type { MouseEvent } from 'react'

import { NextMark } from './NextMark'
import { isRepeatedClick, preventHeldEnter } from './pressOnce'
import styles from './SuggestionBar.module.css'

interface MoreButtonProps {
  /** 이 누름을 막아야 하면 참. 막은 누름부터 다시 잰다. */
  blocks: (event: MouseEvent) => boolean
  /** at은 처리한 때가 아니라 누른 때(이벤트의 timeStamp)다. */
  onPress: (at: number) => void
}

export function MoreButton({ blocks, onPress }: MoreButtonProps) {
  return (
    <button
      type="button"
      className={`${styles.button} ${styles.name}`}
      onKeyDown={preventHeldEnter}
      onClick={(event) => {
        // 이어 누른 click도 막은 누름으로 세게 blocks에 먼저 묻는다.
        if (blocks(event) || isRepeatedClick(event)) return
        onPress(event.timeStamp)
      }}
    >
      더 보기
      <NextMark />
    </button>
  )
}
