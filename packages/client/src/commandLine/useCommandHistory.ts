// 친 명령을 기억하는 훅 — commandHistory.ts를 React에 잇는다. 저장소에는 쓰지 않아 새로 고치면 사라진다.
import { useCallback, useState } from 'react'

import { rememberCommand } from './commandHistory'

export interface CommandHistory {
  /** 오래된 것부터. */
  readonly entries: readonly string[]
  readonly remember: (text: string) => void
}

export function useCommandHistory(): CommandHistory {
  const [entries, setEntries] = useState<readonly string[]>([])
  const remember = useCallback(
    (text: string) => setEntries((before) => rememberCommand(before, text)),
    [],
  )
  return { entries, remember }
}
