// 누른 뒤에도 남아 있는 명령 버튼이 한 번 누름에 한 번만 보내게 하는 규칙.
import type { KeyboardEvent, MouseEvent } from 'react'

/** 더블클릭처럼 이어서 누른 click(2 이상)인지. 키보드로 누른 click은 0이다. */
export function isRepeatedClick(event: MouseEvent): boolean {
  return event.detail > 1
}

/** 누른 뒤에도 초점이 남으므로, Enter를 누르고 있으면 브라우저가 click을 거듭 낸다. 그 click을 막는다. */
export function preventHeldEnter(event: KeyboardEvent): void {
  if (event.repeat && event.key === 'Enter') event.preventDefault()
}
