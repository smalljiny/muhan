// 폭이 바뀌면 사라지는 설정 조작의 초점. 넓은 화면은 머리글의 `설정`과 `로그아웃`, `추가 입력`이고, 좁은 화면은 `설정`
// 패널이다. 넓어지면 머리글의 `설정`, 못 쓰면 `로그아웃`, 없으면 나 패널로, 좁아지면 `메뉴`로 옮긴다.
// 열린 지도로 초점을 옮긴 뒤에 돌도록 App에서 useRegionMap보다 뒤에 부른다.
import { useLayoutEffect, useRef, type RefObject } from 'react'

import { COMPOSE_BODY_ID } from './ComposeBox'
import { focusContainer, useLostFocus, type FocusHandlers } from './useFocusKeeper'
import { isLost } from './useMovedButtonFocus'
import { ELEMENT_ID } from './usePanelSheet'

interface SettingsFocusOptions {
  readonly narrow: boolean
  readonly entered: boolean
  /** 좁은 화면의 `메뉴`. */
  readonly menuRef: RefObject<HTMLButtonElement | null>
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

function focusNarrow(menuRef: SettingsFocusOptions['menuRef']): void {
  menuRef.current?.focus()
  // 글쓰기 칸이 열려 있으면 `메뉴`도 막혀 있다.
  if (isLost(document.activeElement)) document.getElementById(COMPOSE_BODY_ID)?.focus()
}

/** 돌려받은 값은 폭이 바뀌면 사라지는 조작이나 그 틀에 건다. */
export function useSettingsFocus({
  narrow,
  entered,
  menuRef,
  headerButtons,
}: SettingsFocusOptions): FocusHandlers {
  const wasNarrow = useRef(narrow)
  // 폭이 그대로인데 사라졌거나 못 쓰게 된 것은 잊기만 한다.
  const handlers = useLostFocus(() => {
    const resized = wasNarrow.current !== narrow
    if (!resized || !entered || !isLost(document.activeElement)) return
    if (narrow) focusNarrow(menuRef)
    else focusWide(headerButtons)
  })
  // 앞의 효과가 이전 폭과 견준 뒤에 바꾼다.
  useLayoutEffect(() => {
    wasNarrow.current = narrow
  }, [narrow])
  return handlers
}
