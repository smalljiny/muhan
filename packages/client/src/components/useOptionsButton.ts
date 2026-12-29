// 설정 표를 여는 `설정` 버튼과, 같은 규칙으로 자리를 옮기는 `로그아웃` 버튼. 넓은 화면은 머리글에, 좁은 화면은 패널 버튼 옆에 그려 한 번에 하나만 있다.
// 폭이 바뀌면 초점을 새 자리의 버튼으로 옮긴다(useMovedButtonFocus).
import { useRef, type FocusEvent, type KeyboardEvent, type MouseEvent, type RefObject } from 'react'

import { isRepeatedClick, preventHeldEnter } from './pressOnce'
import { useMovedButtonFocus } from './useMovedButtonFocus'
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
  const focus = useMovedButtonFocus({ ref, narrow, disabled })

  const button: OptionsButtonProps = {
    ref,
    disabled,
    onClick: (event) => {
      if (!isRepeatedClick(event)) onClick()
    },
    onKeyDown: preventHeldEnter,
    ...focus,
  }
  return { wide: narrow ? null : button, narrow: narrow ? button : null }
}
