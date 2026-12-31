// 터치 배치의 입력 상태와 초점을 옮기는 요청. 버튼 상태에서는 입력줄이 없고 `입력`이 있으며, 입력 상태에서는 반대다.
// 요청은 상태라 렌더 중에도 부를 수 있고, 옮기는 것은 그린 뒤의 layout effect가 한다.
import { useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'

const next = (count: number): number => count + 1

/** boxOpen은 글쓰기 칸이 열렸는지다. 터치 배치가 아니거나 칸이 열렸으면 늘 버튼 상태다. */
export function useTypingMode(touch: boolean, boxOpen: boolean) {
  const [opened, setOpened] = useState(false)
  const [focusRequest, setFocusRequest] = useState(0)
  const [entryRequest, setEntryRequest] = useState(0)
  const openButtonRef = useRef<HTMLButtonElement>(null)
  const typing = opened && touch && !boxOpen
  // 조건이 돌아왔을 때 되살아나지 않게, 효과가 아니라 렌더 중에 맞춘다.
  if (opened !== typing) setOpened(typing)

  useLayoutEffect(() => {
    if (entryRequest > 0) openButtonRef.current?.focus()
  }, [entryRequest])

  return {
    typing,
    /** 바뀔 때마다 입력란이 초점을 받는다. */
    focusRequest,
    openButtonRef,
    /** 입력줄이 있으면 입력란에, 없으면 `입력`에 초점을 둔다. */
    focusLine: (): void => {
      if (touch && !typing) setEntryRequest(next)
      else setFocusRequest(next)
    },
    /**
     * 누른 이벤트가 끝나기 전에 입력란에 초점을 준다. 늦으면 iOS가 키보드를 띄우지 않을 수 있다. 입력란은 만들어질 때
     * 받은 초점 요청을 따르지 않으므로 만든 뒤에 따로 요청한다.
     */
    open: (): void => {
      flushSync(() => setOpened(true))
      flushSync(() => setFocusRequest(next))
    },
    close: (): void => {
      setOpened(false)
      setEntryRequest(next)
    },
  }
}
