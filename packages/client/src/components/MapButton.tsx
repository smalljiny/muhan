// 지역 지도를 여는 `지도` 버튼. 방 패널에 둔다. 좁은 화면에서 방 패널을 닫은 동안에는 출구 줄의 `메뉴`가
// 그 일을 맡는다. 둘 가운데 보이는 것만 ref를 받는다.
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
