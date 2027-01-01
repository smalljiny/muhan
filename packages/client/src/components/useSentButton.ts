// 추천 줄이 기억하는, 보낸 이어 누르는 버튼. 버튼이 사라졌다가 돌아와도 잊지 않게 버튼을 그리는 쪽이 아니라
// SuggestionBar가 부른다. 거듭 누름을 버리는 버튼은 시계의 이름마다 보낸 때를 따로 재어, 보낸 뒤 700ms 안에 다시 누른
// 것을 버린다.
import { useRef } from 'react'

import { RAPID_PRESS_MS } from './pressOnce'

export function useSentButton() {
  /**
   * 마지막으로 보낸 이어 누르는 버튼의 키. 그 뒤에 줄 안의 다른 것(빈자리도)을 누르거나, 이어 누르는 버튼을 눌렀는데
   * 막혔으면 null이다. 거듭 눌러 막힌 버튼은 누르기 전에도 마지막으로 보낸 것이었으면 그대로 둔다.
   */
  const lastSentKey = useRef<string | null>(null)
  /** 이번 누름이 지운 키. */
  const cleared = useRef<string | null>(null)
  /** 시계의 이름마다 보낸 때. */
  const sentAt = useRef<ReadonlyMap<string, number>>(new Map())

  return {
    lastSentKey,
    /** 줄 안을 누를 때마다 버튼의 onClick보다 먼저 부른다. */
    forget: (): void => {
      cleared.current = lastSentKey.current
      lastSentKey.current = null
    },
    /** 보낸 버튼을 적는다. */
    noteSent: (key: string): void => {
      lastSentKey.current = key
    },
    /**
     * 이 시계로 보낸 지 700ms가 안 됐으면 참. 아니면 이때를 보낸 때로 적는다. 막은 누름부터 다시 재지 않아, 쉬지 않고
     * 두드리면 700ms마다 한 번 나간다. 그동안 자리만 밀린 버튼이 막 온 것이 되지 않게, 이 누름이 지운 것이 이 버튼의
     * 키이면 되돌린다. 사이에 다른 것을 눌렀으면 되돌리지 않는다.
     */
    blocksRepeat: (key: string, clock: string, at: number): boolean => {
      if (at - (sentAt.current.get(clock) ?? -Infinity) >= RAPID_PRESS_MS) {
        sentAt.current = new Map(sentAt.current).set(clock, at)
        return false
      }
      if (cleared.current === key) lastSentKey.current = key
      return true
    },
  }
}
