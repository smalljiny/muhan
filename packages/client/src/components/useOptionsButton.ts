// 설정 표를 여는 `설정` 버튼과 `로그아웃` 버튼. 넓은 화면은 머리글에 두고, 진입한 뒤 좁은 화면은 `설정` 패널에 둔다. 진입하기
// 전의 `로그아웃`은 폭과 상관없이 머리글에 있다. 폭이 바뀔 때 패널과 주고받는 초점은 useSettingsFocus가 옮긴다.
import { useRef, type FocusEvent, type KeyboardEvent, type MouseEvent, type RefObject } from 'react'

import { isRepeatedClick, preventHeldEnter } from './pressOnce'

/** 어느 자리에서든 버튼에 거는 값. */
export interface PressProps {
  readonly disabled: boolean
  readonly onClick: (event: MouseEvent) => void
  readonly onKeyDown: (event: KeyboardEvent) => void
}

/** 머리글의 버튼 요소에 그대로 거는 값. */
export interface OptionsButtonProps extends PressProps {
  readonly ref: RefObject<HTMLButtonElement | null>
  readonly onFocus: (event: FocusEvent) => void
  readonly onBlur: (event: FocusEvent) => void
}

interface OptionsButtonOptions {
  readonly disabled: boolean
  readonly onClick: () => void
}

/** ref는 머리글의 버튼에만 건다. press는 어느 자리에서든 건다. */
export function useOptionsButton({ disabled, onClick }: OptionsButtonOptions) {
  const ref = useRef<HTMLButtonElement>(null)
  const press: PressProps = {
    disabled,
    onClick: (event) => {
      if (!isRepeatedClick(event)) onClick()
    },
    onKeyDown: preventHeldEnter,
  }
  return { ref, press }
}
