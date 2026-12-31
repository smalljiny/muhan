// 폭이 바뀌면 사라지는 설정 조작의 초점. 넓은 화면은 머리글의 `설정`과 `로그아웃`, `추가 입력`이고, 좁은 화면은 `설정` 패널과
// 그것을 여는 버튼이다. 넓어지면 머리글의 `설정`, 못 쓰면 `로그아웃`, 없으면 나 패널로, 좁아지면 여는 버튼으로 옮긴다.
// 열린 지도로 초점을 옮긴 뒤에 돌도록 App에서 useRegionMap보다 뒤에 부른다.
import { useCallback, useLayoutEffect, useRef, type FocusEvent, type RefObject } from 'react'

import { focusContainer } from './useFocusKeeper'
import { isLost } from './useMovedButtonFocus'
import { ELEMENT_ID } from './usePanelSheet'

export interface FocusHandlers {
  readonly onFocus: (event: FocusEvent) => void
  readonly onBlur: (event: FocusEvent) => void
}

export interface SettingsFocus {
  /** 좁은 화면에서 `설정` 패널을 여는 버튼에 건다. */
  readonly openerRef: (element: HTMLButtonElement | null) => void
  /** 폭이 바뀌면 사라지는 조작이나 그 틀에 건다. */
  readonly handlers: FocusHandlers
}

interface SettingsFocusOptions {
  readonly narrow: boolean
  readonly entered: boolean
  /** 머리글의 `설정`과 `로그아웃`. 넓어지면 이 차례로 초점을 줘 본다. */
  readonly headerButtons: readonly RefObject<HTMLButtonElement | null>[]
}

function focusWide(headerButtons: SettingsFocusOptions['headerButtons']): void {
  for (const { current } of headerButtons) {
    // 못 쓰는 버튼은 초점을 받지 않는다.
    current?.focus()
    if (current !== null && document.activeElement === current) return
  }
  const selfPanel = document.getElementById(ELEMENT_ID.self)
  if (selfPanel !== null) focusContainer(selfPanel)
}

export function useSettingsFocus({
  narrow,
  entered,
  headerButtons,
}: SettingsFocusOptions): SettingsFocus {
  const opener = useRef<HTMLButtonElement | null>(null)
  // React는 커밋 중의 blur를 알리지 않으므로, 사라진 요소는 여기에 남아 있다.
  const focused = useRef<Element | null>(null)
  const wasNarrow = useRef(narrow)

  // 폭이 그대로인데 사라졌거나 못 쓰게 된 것은 잊어, 나중에 폭이 바뀔 때 초점을 가져오지 않게 커밋마다 본다.
  useLayoutEffect(() => {
    const resized = wasNarrow.current !== narrow
    wasNarrow.current = narrow
    const last = focused.current
    if (last === null || (last.isConnected && !last.matches(':disabled'))) return
    focused.current = null
    if (!resized || !entered || !isLost(document.activeElement)) return
    if (narrow) opener.current?.focus()
    else focusWide(headerButtons)
  })

  const openerRef = useCallback((element: HTMLButtonElement | null) => {
    opener.current = element
  }, [])

  return {
    openerRef,
    handlers: {
      onFocus: (event) => {
        focused.current = event.target
      },
      onBlur: (event) => {
        // 창이 초점을 잃은 것이면 요소는 여전히 activeElement다.
        if (document.activeElement !== event.target) focused.current = null
      },
    },
  }
}
