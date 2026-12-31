// 줄이 바뀐 뒤 그 자리로 온 버튼에 떨어지는 연타를 가린다. 휴대폰의 연속 탭은 탭마다 detail이 1일 수 있어 때로 가린다.
import { useRef } from 'react'

import { RAPID_PRESS_MS } from './pressOnce'

/** at은 처리한 때가 아니라 일어난 때다. 화면이 밀려 늦게 처리되어도 누른 간격이 그대로다. */
export function useTapGuard() {
  const last = useRef(-Infinity)
  /** 이때부터 막는다. 그리기 전에 일어난 누름이 때를 앞당기지는 않는다. */
  const note = (at: number): void => {
    last.current = Math.max(last.current, at)
  }
  return {
    note,
    /** 막던 것을 푼다. */
    reset: (): void => {
      last.current = -Infinity
    },
    /** 연타면 참. 막은 누름부터 다시 재어, 쉬지 않고 두드리는 동안에는 계속 막는다. */
    blocks: (at: number): boolean => {
      if (at - last.current >= RAPID_PRESS_MS) return false
      note(at)
      return true
    },
  }
}
