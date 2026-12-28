// 좁은 화면에서 아래에서 여는 두 패널(나, 방)의 열림과, 닫을 때 돌아갈 초점을 맡는다. 한 번에 하나만 연다.
// 글쓰기 칸이 열려 있으면(blocked) 두 패널을 막고, 좁은 화면에서는 닫아 둔다.
// 연 패널과 자리가 겹치는 것(cover)이 보이는 동안에는 패널을 감췄다가 되돌린다. 그때 패널의 버튼을 누르면 겹치는 것을 치우고 연다.
import { useCallback, useLayoutEffect, useRef, useState, type FocusEvent } from 'react'

import { focusContainer } from './useFocusKeeper'

export type PanelId = 'self' | 'room'

const ELEMENT_ID: Readonly<Record<PanelId, string>> = { self: 'self-panel', room: 'room-panel' }
const PANEL_IDS = ['self', 'room'] as const

/** 패널(SidePanel)이 받는 상태. */
export interface PanelSheet {
  readonly id: string
  readonly narrow: boolean
  readonly open: boolean
  /** 누르거나 초점이 갈 수 없는지. */
  readonly inert: boolean
  readonly onClose: () => void
}

/** 좁은 화면에서 연 패널과 자리가 겹치는 것. */
interface PanelCover {
  readonly shown: boolean
  /** 초점을 옮기지 않고 치운다. */
  readonly dismiss: () => void
}

export function usePanelSheet(narrow: boolean, blocked: boolean, cover: PanelCover) {
  const [openPanel, setOpenPanel] = useState<PanelId | null>(null)
  const openers = useRef<Partial<Record<PanelId, HTMLButtonElement | null>>>({})
  // 좁은 화면에만 있는 조작에 초점이 있으면, 넓은 화면에서 그 일을 맡는 패널.
  const focusedCounterpart = useRef<PanelId | null>(null)

  // 넓어지면 열린 상태를 버려, 다시 좁아졌을 때 닫힌 채로 시작한다. 막을 때는 초점을 칸이 가져가므로 옮기지 않는다.
  if ((!narrow || blocked) && openPanel !== null) setOpenPanel(null)

  // 폭이 바뀌면 좁은 화면의 버튼과 출구 줄이나 넓은 화면의 패널이 사라진다. 거기 있던 초점을 짝이 되는 쪽으로 옮긴다.
  useLayoutEffect(() => {
    const counterpart = focusedCounterpart.current
    focusedCounterpart.current = null
    for (const panel of PANEL_IDS) {
      const element = document.getElementById(ELEMENT_ID[panel])
      if (narrow && element?.contains(document.activeElement)) openers.current[panel]?.focus()
      if (!narrow && element !== null && counterpart === panel) focusContainer(element)
    }
  }, [narrow])

  const shownPanel = cover.shown ? null : openPanel

  /** 초점을 옮기지 않고 닫는다. */
  const dismiss = useCallback(() => setOpenPanel(null), [])

  const close = useCallback(() => {
    if (openPanel !== null) openers.current[openPanel]?.focus()
    setOpenPanel(null)
  }, [openPanel])

  const sheet = (panel: PanelId): PanelSheet => ({
    id: ELEMENT_ID[panel],
    narrow,
    open: shownPanel === panel,
    inert: blocked,
    onClose: close,
  })

  /** 넓어지면 사라지는 조작에 걸어, 그때 초점을 짝이 되는 패널로 옮기게 한다. */
  const counterpartProps = (panel: PanelId) => ({
    onFocus: () => {
      focusedCounterpart.current = panel
    },
    onBlur: (event: FocusEvent) => {
      if (document.activeElement !== event.target) focusedCounterpart.current = null
    },
  })

  const openerProps = (panel: PanelId) => ({
    ref: (element: HTMLButtonElement | null) => {
      openers.current = { ...openers.current, [panel]: element }
    },
    'aria-expanded': shownPanel === panel,
    'aria-controls': ELEMENT_ID[panel],
    ...counterpartProps(panel),
    onClick: () => {
      if (shownPanel === panel) return close()
      if (cover.shown) cover.dismiss()
      setOpenPanel(panel)
    },
  })

  return { shownPanel, dismiss, sheet, openerProps, counterpartProps }
}
