// 좁은 화면에서 아래에서 여는 세 패널(나, 방, 설정)의 열림과, 닫을 때 돌아갈 초점을 맡는다. 한 번에 하나만 연다.
// 글쓰기 칸이 열려 있으면(blocked) 패널을 모두 막고, 좁은 화면에서는 닫아 둔다.
// 화면 전체를 덮는 것(covered)이 열려 있으면 패널을 모두 막지만, 연 패널은 그대로 둔다.
// 셋 모두 `메뉴`에서 열므로 닫으면 초점은 `메뉴`로 간다.
import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type RefObject,
} from 'react'

import { focusContainer, isWindowBlur } from './useFocusKeeper'

export type PanelId = 'self' | 'room' | 'settings'

export const ELEMENT_ID: Readonly<Record<PanelId, string>> = {
  self: 'self-panel',
  room: 'room-panel',
  settings: 'settings-panel',
}
/** 넓은 화면에 늘 보이는 패널. */
const WIDE_PANELS = ['self', 'room'] as const

/** 패널(SidePanel)이 받는 상태. */
export interface PanelSheet {
  readonly id: string
  readonly narrow: boolean
  readonly open: boolean
  /** 누르거나 초점이 갈 수 없는지. */
  readonly inert: boolean
  readonly onClose: () => void
}

interface PanelSheetOptions {
  readonly narrow: boolean
  readonly blocked: boolean
  readonly covered: boolean
  readonly menuRef: RefObject<HTMLButtonElement | null>
}

export function usePanelSheet({ narrow, blocked, covered, menuRef }: PanelSheetOptions) {
  const [openPanel, setOpenPanel] = useState<PanelId | null>(null)
  const returnsFocus = useRef(false)
  // 좁은 화면에만 있는 출구 줄(`메뉴` 포함)에 초점이 있는지. 넓은 화면에서는 방 패널이 그 일을 맡는다.
  const focusedInExitRow = useRef(false)

  // 넓어지면 열린 상태를 버려, 다시 좁아졌을 때 닫힌 채로 시작한다. 막을 때는 초점을 칸이 가져가므로 옮기지 않는다.
  if ((!narrow || blocked) && openPanel !== null) setOpenPanel(null)

  // 방 패널을 연 동안 출구 줄은 감춰져 있어 `메뉴`가 초점을 받지 못한다. 줄이 다시 보인 커밋 뒤에 옮긴다.
  useLayoutEffect(() => {
    const returning = returnsFocus.current
    returnsFocus.current = false
    if (returning && openPanel === null) menuRef.current?.focus()
  }, [openPanel, menuRef])

  // 폭이 바뀌면 좁은 화면의 출구 줄이나 넓은 화면의 패널이 사라진다. 거기 있던 초점을 짝이 되는 쪽으로 옮긴다.
  useLayoutEffect(() => {
    if (narrow) {
      // useMovedButtonFocus가 방금 `메뉴`에 준 초점일 수 있어 focusedInExitRow는 비우지 않는다.
      const inPanel = WIDE_PANELS.some((panel) =>
        document.getElementById(ELEMENT_ID[panel])?.contains(document.activeElement),
      )
      if (inPanel) menuRef.current?.focus()
      return
    }
    const wasInExitRow = focusedInExitRow.current
    focusedInExitRow.current = false
    const roomPanel = document.getElementById(ELEMENT_ID.room)
    // 사라진 `메뉴`의 초점은 useMovedButtonFocus가 먼저 옮겼을 수 있다.
    const lost = document.activeElement === document.body
    if (wasInExitRow && lost && roomPanel !== null) focusContainer(roomPanel)
  }, [narrow, menuRef])

  /** 초점을 옮기지 않고 닫는다. */
  const dismiss = useCallback(() => setOpenPanel(null), [])

  /** 닫고, 화면에 반영된 뒤 초점을 `메뉴`로 옮긴다. */
  const close = useCallback(() => {
    returnsFocus.current = openPanel !== null
    setOpenPanel(null)
  }, [openPanel])

  const sheet = (panel: PanelId): PanelSheet => ({
    id: ELEMENT_ID[panel],
    narrow,
    open: openPanel === panel,
    inert: blocked || covered,
    onClose: close,
  })

  /** 출구 줄에 건다. 넓어져 줄이 사라지면 초점을 방 패널로 옮긴다. */
  const exitRowFocus = {
    onFocus: () => {
      focusedInExitRow.current = true
    },
    onBlur: (event: FocusEvent) => {
      if (!isWindowBlur(event)) focusedInExitRow.current = false
    },
  }

  return { openPanel, open: setOpenPanel, dismiss, sheet, exitRowFocus }
}
