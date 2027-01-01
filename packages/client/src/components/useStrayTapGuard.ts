// 이어 두드리던 손가락이 그 자리로 온 다른 일의 버튼에 떨어진 누름을 가린다. 키가 같으면 같은 일로 보고 막지 않는다.
import { useCallback, useRef, type MouseEvent } from 'react'

import { isPointerClick, RAPID_PRESS_MS, SAME_SPOT_PX } from './pressOnce'

/** 마지막으로 보낸 일의 키와 누른 자리. at은 그 뒤에 막은 누름이 있으면 막은 누름의 때다. */
interface SentPress {
  readonly key: string
  readonly x: number
  readonly y: number
  readonly at: number
}

/** 버릴 누름이면 참이다. 키가 같으면 같은 일이다. */
export type StrayTapGuard = (event: MouseEvent, key: string) => boolean

/**
 * 버릴 누름을 가리는 함수를 준다. enabled가 거짓이면 아무것도 막지 않는다. enabled가 같으면 함수의 참조도 같아,
 * 메모한 것에 내려보내도 다시 그리지 않는다.
 */
export function useStrayTapGuard(enabled: boolean): StrayTapGuard {
  const last = useRef<SentPress | null>(null)
  return useCallback(
    (event, key) => {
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
    },
    [enabled],
  )
}
