// 초점이 있던 버튼이 이동으로 사라지거나 연결이 끊겨 못 쓰게 되면 초점이 문서 처음으로 돌아간다. 그때 버튼을 담은
// 틀로 초점을 옮긴다. React는 커밋 중의 blur를 알리지 않으므로, 사라진 버튼은 ref에 남아 있다.
import { useLayoutEffect, useRef, type FocusEvent } from 'react'

/**
 * 보통은 초점을 받지 않는 틀에 초점을 둔다. tabindex는 초점이 있는 동안에만 붙인다. 늘 붙어 있으면 브라우저가
 * 스크롤 칸을 탭 순서에서 빼, 안에 버튼이 없을 때 키보드로 스크롤할 수 없다.
 */
export function focusContainer(element: HTMLElement): void {
  const release = () => {
    // 창이 초점을 잃은 것이면 요소는 여전히 activeElement다.
    if (document.activeElement === element) return
    element.removeAttribute('tabindex')
    element.removeEventListener('blur', release)
  }
  element.tabIndex = -1
  element.addEventListener('blur', release)
  element.focus({ preventScroll: true })
  // 막히거나 감춰진 틀은 초점을 받지 못해 blur도 오지 않는다.
  release()
}

/** 창이 초점을 잃은 blur인지. 그때는 초점이 있던 요소가 여전히 activeElement다. */
export const isWindowBlur = (event: FocusEvent): boolean => document.activeElement === event.target

export interface FocusHandlers {
  readonly onFocus: (event: FocusEvent) => void
  readonly onBlur: (event: FocusEvent) => void
}

/** 초점이 있던 요소가 사라지거나 못 쓰게 되면 그 커밋의 레이아웃 효과에서 recover를 한 번 부른다. */
export function useLostFocus(recover: () => void): FocusHandlers {
  const focused = useRef<Element | null>(null)

  // 무엇이 사라지는지 알 수 없어 커밋마다 본다.
  useLayoutEffect(() => {
    const last = focused.current
    if (last === null || (last.isConnected && !last.matches(':disabled'))) return
    focused.current = null
    recover()
  })

  return {
    onFocus: (event) => {
      focused.current = event.target
    },
    onBlur: (event) => {
      if (!isWindowBlur(event)) focused.current = null
    },
  }
}

/** 돌려받은 값을 틀 요소에 건다. */
export function useFocusKeeper() {
  const ref = useRef<HTMLDivElement>(null)
  const handlers = useLostFocus(() => {
    if (ref.current !== null) focusContainer(ref.current)
  })
  return { ref, ...handlers }
}
