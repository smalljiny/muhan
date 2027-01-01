// 이어 두드리던 손가락이 그 자리로 온 다른 일의 버튼에 떨어진 누름을 가린다. 키가 같으면 같은 일로 보고 막지 않는다.
import { useRef, type MouseEvent } from 'react'

import { isPointerClick, RAPID_PRESS_MS, SAME_SPOT_PX } from './pressOnce'

/** 마지막으로 보낸 일의 키와 누른 자리. at은 그 뒤에 막은 누름이 있으면 막은 누름의 때다. */
interface SentPress {
  readonly key: string
  readonly x: number
  readonly y: number
  readonly at: number
}

/** 버릴 누름이면 참을 돌려주는 함수를 준다. enabled가 거짓이면 아무것도 막지 않는다. */
export function useStrayTapGuard(enabled: boolean) {
  const last = useRef<SentPress | null>(null)
  return (event: MouseEvent, key: string): boolean => {
    if (!enabled || !isPointerClick(event)) return false
    const { clientX: x, clientY: y, timeStamp: at } = event
    const sent = last.current
    if (
      sent !== null &&
      sent.key !== key &&
      at - sent.at < RAPID_PRESS_MS &&
      Math.hypot(x - sent.x, y - sent.y) < SAME_SPOT_PX
    ) {
      // 키와 자리는 보낸 누름의 것을 둔다. 막은 누름의 것으로 바꾸면 다음 탭이 같은 일로 보여 나간다.
      last.current = { ...sent, at }
      return true
    }
    last.current = { key, x, y, at }
    return false
  }
}
