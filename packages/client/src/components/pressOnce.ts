// click과 키가 어떻게 눌렸는지 가르는 규칙. 누른 뒤에도 남아 있는 명령 버튼이 한 번 누름에 한 번만 보내게 한다.
import type { KeyboardEvent, MouseEvent } from 'react'

/** 이보다 짧은 간격으로 누르면 연타로 본다. 바뀐 이름을 읽고 누르는 데는 이보다 오래 걸린다. */
export const RAPID_PRESS_MS = 700

/** 연속 탭의 둘째 탭이 첫 탭에서 이만큼(px)은 벗어나지 않는다. */
export const SAME_SPOT_PX = 24

/** 더블클릭처럼 이어서 누른 click(2 이상)인지. 키보드로 누른 click은 0이다. */
export function isRepeatedClick(event: MouseEvent): boolean {
  return event.detail > 1
}

/**
 * 누른 것이 사라져 그 자리로 온 버튼이나 글에, 이어 누른 나머지가 떨어지지 않게 캡처 단계에서 막는다. 초점도 그대로 둔다.
 * 새로 누르면 그만둔다. 마우스의 더블클릭만 막는다. 휴대폰의 연속 탭은 탭마다 detail이 1일 수 있어 막지 못한다.
 */
export function swallowRepeatedPress(): void {
  const listening = new AbortController()
  const options = { capture: true, signal: listening.signal }
  const swallow = (event: globalThis.MouseEvent) => {
    if (event.detail <= 1) return listening.abort()
    event.stopPropagation()
    event.preventDefault()
  }
  document.addEventListener('mousedown', swallow, options)
  document.addEventListener('click', swallow, options)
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
