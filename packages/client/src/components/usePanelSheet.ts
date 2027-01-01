// 좁은 화면에서 아래에서 여는 세 패널(나, 방, 설정)의 열림과, 닫을 때 돌아갈 초점을 맡는다. 한 번에 하나만 연다.
// 글쓰기 칸이 열려 있으면(blocked) 패널을 모두 막고, 좁은 화면에서는 닫아 둔다.
// 화면 전체를 덮는 것(covered)이 열려 있으면 패널을 모두 막지만, 연 패널은 그대로 둔다.
// 셋 모두 `메뉴`에서 열므로 닫으면 초점은 `메뉴`로 간다. 방 패널을 추천 줄의 `더 보기`로 열어도 같다.
// 여는 길은 둘이다. `메뉴`로 연 패널(open)은 여기서 막지 않는다. `더 보기`로 연 방 패널(openRoomAt)은 누른 버튼의
// 자리를 덮으므로, 이어 두드린 손가락이 안의 버튼에 떨어지지 않게 RAPID_PRESS_MS 동안 막는다. 막은 누름부터 다시 잰다.
// 패널 안에서 두드리던 자리로 온 버튼은 RoomPanel, InventoryPanel, FavoriteCommandPicker가 막는다.
import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type RefObject,
} from 'react'

import { focusContainer, isWindowBlur } from './useFocusKeeper'
import { useTapGuard } from './useTapGuard'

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
  /** 이때(이벤트의 timeStamp) 누른 것을 버려야 하는지. 버리면 그 누름부터 다시 잰다. */
  readonly blocksPress: (at: number) => boolean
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
  const { note, reset, blocks } = useTapGuard()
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

  /** 누름을 막지 않고 패널을 연다. 앞서 눌러 연 방 패널의 남은 시각은 버린다. */
  const open = (panel: PanelId) => {
    reset()
    setOpenPanel(panel)
  }

  /** at(click의 timeStamp)에 누른 버튼으로 방 패널을 연다. 이때부터 안의 누름을 막는다. */
  const openRoomAt = (at: number) => {
    reset()
    note(at)
    setOpenPanel('room')
  }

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
    // 닫거나 넓어지면 연 패널이 없어, 남은 시각이 늘 보이는 방 패널을 막지 않는다.
    blocksPress: (at) => openPanel === panel && blocks(at),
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

  return { openPanel, open, openRoomAt, dismiss, sheet, exitRowFocus }
}
