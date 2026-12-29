// 폭에 따라 자리를 옮기는 버튼(`설정`, `로그아웃`, `지도`)의 초점. 폭이 바뀌면 한쪽 버튼이 사라지고 다른 쪽이 나오므로, 초점이
// 있었으면 새 버튼으로 옮긴다. React는 커밋 중의 blur를 알리지 않아, 사라진 버튼에 초점이 있었던 것은 ref에 남아 있다.
import { useLayoutEffect, useRef, type FocusEvent, type RefObject } from 'react'

interface MovedButton {
  /** 지금 보이는 버튼. */
  readonly ref: RefObject<HTMLButtonElement | null>
  readonly narrow: boolean
  readonly disabled: boolean
}

/** 요소가 사라져 문서로 돌아갔거나, 감춘 패널 안에 남았는지. */
const isLost = (element: Element | null): boolean =>
  element === null || element === document.body || element.closest('[hidden]') !== null

/** 돌려받은 값은 두 자리의 버튼에 함께 건다. */
export function useMovedButtonFocus({ ref, narrow, disabled }: MovedButton) {
  const focused = useRef(false)

  // 못 쓰게 된 버튼은 blur를 알리지 않고 초점을 잃을 수 있다. 다시 쓰게 된 뒤에 초점을 가져오지 않게 잊는다.
  useLayoutEffect(() => {
    if (disabled) focused.current = false
  }, [disabled])

  useLayoutEffect(() => {
    if (focused.current && isLost(document.activeElement)) ref.current?.focus()
  }, [narrow])

  return {
    onFocus: () => {
      focused.current = true
    },
    onBlur: (event: FocusEvent) => {
      // 창이 초점을 잃은 것이면 버튼은 여전히 activeElement다.
      if (document.activeElement !== event.target) focused.current = false
    },
  }
}
