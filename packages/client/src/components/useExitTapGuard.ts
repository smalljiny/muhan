// 이어 두드리던 손가락이 그 자리로 온 다른 출구에 떨어진 누름을 가린다. 같은 방향으로 이어 걷는 것은 막지 않는다.
import { useRef, type MouseEvent } from 'react'

import { isPointerClick, RAPID_PRESS_MS, SAME_SPOT_PX } from './pressOnce'

/** 마지막으로 보낸 출구의 이름과 누른 자리. at은 그 뒤에 막은 누름이 있으면 막은 누름의 때다. */
interface ExitPress {
  readonly name: string
  readonly x: number
  readonly y: number
  readonly at: number
}

/** 버릴 누름이면 참을 돌려주는 함수를 준다. enabled가 거짓이면 아무것도 막지 않는다. */
export function useExitTapGuard(enabled: boolean) {
  const last = useRef<ExitPress | null>(null)
  return (event: MouseEvent, name: string): boolean => {
    if (!enabled || !isPointerClick(event)) return false
    const { clientX: x, clientY: y, timeStamp: at } = event
    const sent = last.current
    if (
      sent !== null &&
      sent.name !== name &&
      at - sent.at < RAPID_PRESS_MS &&
      Math.hypot(x - sent.x, y - sent.y) < SAME_SPOT_PX
    ) {
      // 이름과 자리는 보낸 누름의 것을 둔다. 막은 누름의 것으로 바꾸면 다음 탭이 같은 출구로 보여 나간다.
      last.current = { ...sent, at }
      return true
    }
    last.current = { name, x, y, at }
    return false
  }
}
