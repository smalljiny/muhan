// 글자 크기 상태 훅 — 고른 크기를 저장소에서 복원하고 <html>의 data-text-size에 단다. styles/tokens.css가 그 속성으로
// 글자 변수를 덮어쓴다(web-client-text-size 스펙 §3.1·§3.2).
import { useCallback, useLayoutEffect, useState } from 'react'

import { browserStorage, type BrowserStorage } from './browserStorage'
import { loadTextSize, saveTextSize, type TextSize } from './textSizeStorage'

export interface TextSizeState {
  readonly size: TextSize
  readonly choose: (size: TextSize) => void
}

/** 지금 크기와 고르는 함수. 저장소는 마운트할 때 한 번 정하며, 주입하지 않으면 localStorage다. */
export function useTextSize(injected?: BrowserStorage): TextSizeState {
  const [storage] = useState(() => injected ?? browserStorage())
  const [size, setSize] = useState<TextSize>(() =>
    storage === null ? 'normal' : loadTextSize(storage),
  )

  // 첫 화면이 보통 크기로 그려졌다가 튀지 않게, 그리기 전에 도는 layout effect에서 단다.
  useLayoutEffect(() => {
    const root = document.documentElement
    if (size === 'normal') root.removeAttribute('data-text-size')
    else root.setAttribute('data-text-size', size)
  }, [size])

  const choose = useCallback(
    (next: TextSize) => {
      setSize(next)
      if (storage !== null) saveTextSize(storage, next)
    },
    [storage],
  )

  return { size, choose }
}
