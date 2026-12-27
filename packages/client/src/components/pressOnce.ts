// click과 키가 어떻게 눌렸는지 가르는 규칙. 누른 뒤에도 남아 있는 명령 버튼이 한 번 누름에 한 번만 보내게 한다.
import type { KeyboardEvent, MouseEvent } from 'react'

/** 더블클릭처럼 이어서 누른 click(2 이상)인지. 키보드로 누른 click은 0이다. */
export function isRepeatedClick(event: MouseEvent): boolean {
  return event.detail > 1
}

/** 키보드가 아니라 마우스나 손가락으로 누른 click인지. 키보드로 누른 click은 detail이 0이다. */
export function isPointerClick(event: MouseEvent): boolean {
  return event.detail !== 0
}

/** 누른 뒤에도 초점이 남으므로, Enter를 누르고 있으면 브라우저가 click을 거듭 낸다. 그 click을 막는다. */
export function preventHeldEnter(event: KeyboardEvent): void {
  if (event.repeat && event.key === 'Enter') event.preventDefault()
}

/** 한글을 조합하는 중에 누른 키인지. 조합 중인데 isComposing이 거짓인 브라우저는 keyCode 229로 가린다. */
export function isComposingKey({ isComposing, keyCode }: globalThis.KeyboardEvent): boolean {
  return isComposing || keyCode === 229
}
