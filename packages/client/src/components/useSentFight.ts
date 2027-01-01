// 추천 줄이 기억하는, 보낸 싸움 버튼. 버튼이 사라졌다가 돌아와도 잊지 않게 FightButtons가 아니라 SuggestionBar가 부른다.
// `마셔`는 누를 때마다 약이 줄어, 보낸 뒤 700ms 안에 다시 누른 것을 버린다. 약의 이름이 달라도 버린다.
import { useRef } from 'react'

import { RAPID_PRESS_MS } from './pressOnce'

export function useSentFight() {
  /**
   * 마지막으로 보낸 싸움 버튼의 키. 그 뒤에 줄 안의 다른 것(빈자리도)을 누르거나, 싸움 버튼을 눌렀는데 막혔으면
   * null이다. 거듭 눌러 막힌 `마셔`는 누르기 전에도 마지막으로 보낸 것이었으면 그대로 둔다.
   */
  const lastFight = useRef<string | null>(null)
  /** 이번 누름이 지운 키. */
  const cleared = useRef<string | null>(null)
  const drankAt = useRef(-Infinity)

  return {
    lastFight,
    /** 줄 안을 누를 때마다 버튼의 onClick보다 먼저 부른다. */
    forget: (): void => {
      cleared.current = lastFight.current
      lastFight.current = null
    },
    /** 보낸 버튼을 적는다. */
    noteSent: (key: string): void => {
      lastFight.current = key
    },
    /**
     * 약을 보낸 지 700ms가 안 됐으면 참. 아니면 이때를 보낸 때로 적는다. 막은 누름부터 다시 재지 않아, 쉬지 않고
     * 두드리면 700ms마다 한 번 나간다. 그동안 자리만 밀린 `마셔`가 막 온 것이 되지 않게, 이 누름이 지운 것이 이 버튼의
     * 키이면 되돌린다. 사이에 다른 것을 눌렀으면 되돌리지 않는다.
     */
    blocksDrink: (key: string, at: number): boolean => {
      if (at - drankAt.current >= RAPID_PRESS_MS) {
        drankAt.current = at
        return false
      }
      if (cleared.current === key) lastFight.current = key
      return true
    },
  }
}
