// 설정 표를 여는 `설정` 버튼과, 같은 규칙으로 자리를 옮기는 `로그아웃` 버튼. 넓은 화면은 머리글에, 좁은 화면은 패널 버튼 옆에 그려 한 번에 하나만 있다.
// 폭이 바뀌면 한쪽 버튼이 사라지고 다른 쪽이 생기므로, 초점이 있었으면 새 버튼으로 옮긴다. React는 커밋 중의 blur를
// 알리지 않아, 사라진 버튼에 초점이 있었던 것은 ref에 남아 있다.
import {
  useLayoutEffect,
  useRef,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type RefObject,
} from 'react'

import { isRepeatedClick, preventHeldEnter } from './pressOnce'
import { useNarrowViewport } from './useNarrowViewport'

/** 버튼 요소에 그대로 거는 값. */
export interface OptionsButtonProps {
  readonly ref: RefObject<HTMLButtonElement | null>
  readonly disabled: boolean
  readonly onClick: (event: MouseEvent) => void
  readonly onKeyDown: (event: KeyboardEvent) => void
  readonly onFocus: () => void
  readonly onBlur: (event: FocusEvent) => void
}

interface OptionsButtonOptions {
  readonly disabled: boolean
  readonly onClick: () => void
}

/** 지금 폭에서 그릴 자리에만 버튼의 값을 주고 다른 자리는 null이다. */
export function useOptionsButton({ disabled, onClick }: OptionsButtonOptions) {
  // 두 자리의 버튼이 한 커밋에서 바뀌도록, 머리글과 게임 화면이 따로 정하지 않고 여기서 한 번에 정한다.
  const narrow = useNarrowViewport()
  const ref = useRef<HTMLButtonElement>(null)
  const focused = useRef(false)

  // 못 쓰게 된 버튼은 blur를 알리지 않고 초점을 잃을 수 있다. 다시 쓰게 된 뒤에 초점을 가져오지 않게 잊는다.
  useLayoutEffect(() => {
    if (disabled) focused.current = false
  }, [disabled])

  useLayoutEffect(() => {
    if (focused.current && document.activeElement === document.body) ref.current?.focus()
  }, [narrow])

  const button: OptionsButtonProps = {
    ref,
    disabled,
    onClick: (event) => {
      if (!isRepeatedClick(event)) onClick()
    },
    onKeyDown: preventHeldEnter,
    onFocus: () => {
      focused.current = true
    },
    onBlur: (event) => {
      // 창이 초점을 잃은 것이면 버튼은 여전히 activeElement다.
      if (document.activeElement !== event.target) focused.current = false
    },
  }
  return { wide: narrow ? null : button, narrow: narrow ? button : null }
}
