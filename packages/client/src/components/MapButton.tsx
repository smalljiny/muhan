// 지역 지도를 여는 `지도` 버튼. 넓은 화면은 방 패널에, 좁은 화면은 출구 줄 끝에 두고, 좁은 화면에서 방 패널을 연 동안에는
// 패널의 것만 보인다. 그래서 보이는 버튼은 늘 하나이고, 그것만 ref를 받는다.
import type { FocusEvent, RefObject } from 'react'

import { isRepeatedClick, preventHeldEnter } from './pressOnce'

export interface MapButtonProps {
  /** 보이는 버튼에만 준다. */
  ref: RefObject<HTMLButtonElement | null> | undefined
  disabled: boolean | undefined
  onOpen: () => void
  onFocus: () => void
  onBlur: (event: FocusEvent) => void
}

export function MapButton({
  onOpen,
  className,
  ...props
}: MapButtonProps & { className: string | undefined }) {
  return (
    <button
      type="button"
      {...props}
      className={className}
      onKeyDown={preventHeldEnter}
      onClick={(event) => {
        if (!isRepeatedClick(event)) onOpen()
      }}
    >
      지도
    </button>
  )
}
