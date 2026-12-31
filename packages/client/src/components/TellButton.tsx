// 입력하는 동안 입력란 위에 남기는 `<이름>에게 이야기`. 추천 줄을 감추므로, 귓속말을 하려던 사람이 방에 말하지 않게 이것만
// 보인다. 글은 그대로인데 막 온 버튼의 누름은 추천 줄(SuggestionBar의 useArrivals)과 같은 뜻으로 보내지 않는다.
import { useLayoutEffect, useRef, type MouseEvent } from 'react'

import type { TellSuggestion } from '../commandLine/suggestions'
import { isPointerClick, isRepeatedClick, RAPID_PRESS_MS } from './pressOnce'
import styles from './TellButton.module.css'
import type { FocusHandlers } from './useFocusKeeper'

export interface TellButtonProps {
  /** null이면 그리지 않는다. 막 온 것을 알 수 있게, 없을 때도 이 컴포넌트는 남겨 둔다. */
  suggestion: TellSuggestion | null
  /** 입력줄의 글. 사람만 바꾸므로, 글과 함께 바뀐 버튼은 막 온 것으로 보지 않는다. */
  text: string
  /** 이 글을 친 것처럼 보낸다. at은 누른 때(이벤트의 timeStamp)다. */
  onRun: (text: string, byPointer: boolean, at: number) => void
  disabled: boolean
  focusHandlers?: FocusHandlers | undefined
}

/** 글은 그대로인데 막 나타났거나 대상이 바뀐 버튼을 눌렀는지 알리는 함수를 돌려준다. label은 없으면 null이다. */
function useArrival(label: string | null, text: string): (at: number) => boolean {
  const drawn = useRef({ label, text })
  const arrivedAt = useRef(-Infinity)

  useLayoutEffect(() => {
    const before = drawn.current
    drawn.current = { label, text }
    if (before.text !== text) arrivedAt.current = -Infinity
    else if (before.label !== label) arrivedAt.current = performance.now()
  }, [label, text])

  return (at) => {
    if (at - arrivedAt.current >= RAPID_PRESS_MS) return false
    // 쉬지 않고 두드리는 동안에는 계속 막 온 것으로 둔다. 그리기 전에 일어난 누름이 온 때를 앞당기지는 않는다.
    arrivedAt.current = Math.max(arrivedAt.current, at)
    return true
  }
}

export function TellButton({ suggestion, text, onRun, disabled, focusHandlers }: TellButtonProps) {
  const pressArrival = useArrival(suggestion?.label ?? null, text)
  if (suggestion === null) return null

  const press = (event: MouseEvent): void => {
    const arrived = pressArrival(event.timeStamp)
    if (arrived || isRepeatedClick(event)) return
    onRun(suggestion.text, isPointerClick(event), event.timeStamp)
  }

  return (
    <button
      // 누르는 동안 대상이 바뀌면 다른 버튼이 되어 그 누름을 이어받지 않는다.
      key={suggestion.label}
      {...focusHandlers}
      type="button"
      className={styles.tell}
      disabled={disabled}
      // 입력란의 초점을 가져가면 화면 키보드가 내려간다.
      onMouseDown={(event) => event.preventDefault()}
      onClick={press}
    >
      {suggestion.label}
    </button>
  )
}
