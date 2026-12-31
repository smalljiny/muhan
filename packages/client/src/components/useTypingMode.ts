// 터치 배치의 입력 상태와 초점을 옮기는 요청. 버튼 상태에서는 입력줄이 없고 `입력`이 있으며, 입력 상태에서는 반대다.
// 요청은 상태라 렌더 중에도 부를 수 있고, 옮기는 것은 그린 뒤의 layout effect가 한다.
// 한 줄 대화 중에는 버튼 상태에도 입력줄이 있고 `입력`이 없다. 입력란이 초점을 받으면 입력 상태가 된다.
// 화면 키보드가 내려가면 저절로 버튼 상태가 된다. Android의 뒤로 가기는 초점을 그대로 두고 키보드만 내리므로, 초점이
// 아니라 보이는 높이로 안다.
import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { flushSync } from 'react-dom'

import { isLost } from './useMovedButtonFocus'
import { KEYBOARD_MIN_HEIGHT, type VisibleSize } from './useVisibleViewport'

/** 새로 잰 뒤 이만큼(ms)은 앞의 키보드가 내려가거나 화면이 도는 중일 수 있다. */
const SETTLE_MS = 500

interface Typing {
  /** 그동안 본 가장 낮은 보이는 크기. 아직 재지 못했으면 null이다. */
  readonly lowest: VisibleSize | null
  /** 새로 잰 때. 그 뒤에 더 낮아졌으면 키보드가 올라온 것을 본 것이라 null이다. */
  readonly freshAt: number | null
}

interface TypingConditions {
  readonly touch: boolean
  /** 글쓰기 칸이 열렸는지. 터치 배치가 아니거나 칸이 열렸으면 늘 버튼 상태다. */
  readonly boxOpen: boolean
  /** 지금 보이는 크기. 확대 중이거나 모르면 null이고, 그동안에는 재지 않는다. */
  readonly size: VisibleSize | null
}

const OPENED: Typing = { lowest: null, freshAt: null }

const next = (count: number): number => count + 1

/** 조건이 바뀐 뒤의 입력 상태. null이면 버튼 상태다. 바뀔 것이 없으면 받은 것을 그대로 돌려준다. */
export function settleTyping(
  typing: Typing | null,
  { touch, boxOpen, size, now }: TypingConditions & { readonly now: number },
): Typing | null {
  if (typing === null || !touch || boxOpen) return null
  if (size === null) return typing
  const { lowest, freshAt } = typing
  // 폭이 바뀌면 화면을 돌린 것이라 앞의 높이와 견줄 수 없다.
  if (lowest === null || lowest.width !== size.width) return { lowest: size, freshAt: now }
  if (size.height < lowest.height) return { lowest: size, freshAt: null }
  if (size.height - lowest.height < KEYBOARD_MIN_HEIGHT) return typing
  return freshAt !== null && now - freshAt < SETTLE_MS ? { lowest: size, freshAt } : null
}

interface TypingOptions extends TypingConditions {
  /** `입력`이 없는 한 줄 대화 중에 초점을 둘 `메뉴`. */
  readonly menuRef: RefObject<HTMLButtonElement | null>
}

type ButtonRef = RefObject<HTMLButtonElement | null>

/** 버튼 상태의 `입력`에, 없으면(한 줄 대화) `메뉴`에 초점을 둔다. */
function focusEntry(open: ButtonRef, menu: ButtonRef): void {
  ;(open.current ?? menu.current)?.focus()
}

export function useTypingMode({ menuRef, ...conditions }: TypingOptions) {
  const { touch, boxOpen } = conditions
  const [stored, setStored] = useState<Typing | null>(null)
  const [closedByKeyboard, setClosedByKeyboard] = useState(false)
  const [focusRequest, setFocusRequest] = useState(0)
  const [entryRequest, setEntryRequest] = useState(0)
  const openButtonRef = useRef<HTMLButtonElement>(null)
  const lineRef = useRef<HTMLFormElement>(null)
  const settled = settleTyping(stored, { ...conditions, now: performance.now() })
  // 조건이 돌아왔을 때 되살아나지 않게, 효과가 아니라 렌더 중에 맞춘다.
  if (settled !== stored) {
    setStored(settled)
    if (settled === null) setClosedByKeyboard(touch && !boxOpen)
  }
  const typing = settled !== null

  useLayoutEffect(() => {
    if (entryRequest > 0) focusEntry(openButtonRef, menuRef)
  }, [entryRequest, menuRef])

  // 저절로 닫혀 초점이 입력줄과 함께 사라졌거나 대화 중이라 남은 입력줄에 있으면 버튼으로 옮긴다. 남은 입력란에 두면
  // 다시 두드려도 초점을 새로 받지 않아 입력 상태가 되지 않는다. 로그나 지도에 있던 초점은 그대로 둔다.
  useLayoutEffect(() => {
    if (!closedByKeyboard) return
    const focused = document.activeElement
    if (!isLost(focused) && lineRef.current?.contains(focused) !== true) return
    focusEntry(openButtonRef, menuRef)
  }, [closedByKeyboard, menuRef])

  const startTyping = (): void => {
    setStored(OPENED)
    setClosedByKeyboard(false)
  }

  return {
    typing,
    /** 마지막 입력 상태가 키보드가 내려가 저절로 끝났는지. */
    closedByKeyboard,
    /** 바뀔 때마다 입력란이 초점을 받는다. */
    focusRequest,
    openButtonRef,
    /** 입력줄의 form에 건다. */
    lineRef,
    /** 입력 상태면 입력란에, 버튼 상태면 `입력`에 초점을 둔다. `입력`이 없으면 `메뉴`다. */
    focusLine: (): void => {
      if (touch && !typing) setEntryRequest(next)
      else setFocusRequest(next)
    },
    /**
     * 누른 이벤트가 끝나기 전에 입력란에 초점을 준다. 늦으면 iOS가 키보드를 띄우지 않을 수 있다. 입력란은 만들어질 때
     * 받은 초점 요청을 따르지 않으므로 만든 뒤에 따로 요청한다.
     */
    open: (): void => {
      flushSync(startTyping)
      flushSync(() => setFocusRequest(next))
    },
    /** 터치 배치에서, 대화 중에 보이는 입력란이 초점을 받았다. */
    noteInputFocus: (): void => {
      if (!typing) startTyping()
    },
    close: (): void => {
      setStored(null)
      setEntryRequest(next)
    },
  }
}
