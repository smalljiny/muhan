// 양옆 패널의 틀. 넓은 화면에서는 늘 보이는 칸이고, 좁은 화면에서는 아래에서 여는 패널이다. 내용은 한 벌만 그린다.
// - 닫힌 패널은 hidden이라 접근성 트리와 탭 순서에서 빠진다.
// - 열면 패널로 초점을 옮긴다. 닫을 때 초점을 돌려주는 것은 usePanelSheet가 맡는다.
import { useEffect, useLayoutEffect, type FocusEvent, type ReactNode } from 'react'

import styles from './SidePanel.module.css'
import { focusContainer, useFocusKeeper } from './useFocusKeeper'
import type { PanelSheet } from './usePanelSheet'

export interface SidePanelProps {
  sheet: PanelSheet
  role?: 'complementary' | 'group'
  label?: string
  side: 'left' | 'right'
  onFocus?: (event: FocusEvent) => void
  onBlur?: (event: FocusEvent) => void
  children: ReactNode
}

export function SidePanel({ sheet, role, label, side, onFocus, onBlur, children }: SidePanelProps) {
  const { id, narrow, open, inert, onClose } = sheet
  const keeper = useFocusKeeper()
  const { ref } = keeper

  useLayoutEffect(() => {
    if (open && ref.current !== null) focusContainer(ref.current)
  }, [open, ref])

  // 초점이 로그나 머리글에 있어도 닫히게 문서에서 듣는다.
  useEffect(() => {
    if (!open) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', closeOnEscape)
    return () => document.removeEventListener('keydown', closeOnEscape)
  }, [open, onClose])

  return (
    <div
      ref={ref}
      id={id}
      role={role}
      aria-label={label}
      hidden={narrow && !open}
      inert={inert}
      className={`${styles.panel} ${styles[side]}`}
      onFocus={(event) => {
        keeper.onFocus(event)
        onFocus?.(event)
      }}
      onBlur={(event) => {
        keeper.onBlur(event)
        onBlur?.(event)
      }}
    >
      {narrow && (
        <button type="button" className={styles.close} onClick={onClose}>
          닫기
        </button>
      )}
      {children}
    </div>
  )
}
