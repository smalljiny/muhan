// 좁은 화면에서 아래에서 여는 두 패널(나, 방)의 열림과, 닫을 때 돌아갈 초점을 맡는다. 한 번에 하나만 연다.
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
  readonly onClose: () => void
}

export function usePanelSheet(narrow: boolean) {
  const [openPanel, setOpenPanel] = useState<PanelId | null>(null)
  const openers = useRef<Partial<Record<PanelId, HTMLButtonElement | null>>>({})
  const focusedOpener = useRef<PanelId | null>(null)

  // 넓어지면 열린 상태를 버려, 다시 좁아졌을 때 닫힌 채로 시작한다.
  if (!narrow && openPanel !== null) setOpenPanel(null)

  // 폭이 바뀌면 좁은 화면의 버튼이나 넓은 화면의 패널이 사라진다. 거기 있던 초점을 짝이 되는 쪽으로 옮긴다.
  useLayoutEffect(() => {
    const opener = focusedOpener.current
    focusedOpener.current = null
    for (const panel of PANEL_IDS) {
      const element = document.getElementById(ELEMENT_ID[panel])
      if (narrow && element?.contains(document.activeElement)) openers.current[panel]?.focus()
      if (!narrow && element !== null && opener === panel) focusContainer(element)
    }
  }, [narrow])

  /** 초점을 옮기지 않고 닫는다. */
  const dismiss = useCallback(() => setOpenPanel(null), [])

  const close = useCallback(() => {
    if (openPanel !== null) openers.current[openPanel]?.focus()
    setOpenPanel(null)
  }, [openPanel])

  const sheet = (panel: PanelId): PanelSheet => ({
    id: ELEMENT_ID[panel],
    narrow,
    open: openPanel === panel,
    onClose: close,
  })

  const openerProps = (panel: PanelId) => ({
    ref: (element: HTMLButtonElement | null) => {
      openers.current = { ...openers.current, [panel]: element }
    },
    'aria-expanded': openPanel === panel,
    'aria-controls': ELEMENT_ID[panel],
    onFocus: () => {
      focusedOpener.current = panel
    },
    onBlur: (event: FocusEvent) => {
      if (document.activeElement !== event.target) focusedOpener.current = null
    },
    onClick: () => (openPanel === panel ? close() : setOpenPanel(panel)),
  })

  return { openPanel, dismiss, sheet, openerProps }
}
