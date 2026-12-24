// 처음 들어온 사람의 안내를 닫은 상태 훅 — 저장소에서 복원하고, 닫으면 저장한다(docs/specs/transport-shell.md 「처음 들어온 사람의 안내」).
import { useCallback, useState } from 'react'

import { browserStorage, type BrowserStorage } from './browserStorage'
import { loadFirstStepsDismissed, saveFirstStepsDismissed } from './firstStepsStorage'

export interface FirstStepsState {
  readonly dismissed: boolean
  readonly dismiss: () => void
}

/** 저장소는 마운트할 때 한 번 정하며, 주입하지 않으면 localStorage다. */
export function useFirstSteps(injected?: BrowserStorage): FirstStepsState {
  const [storage] = useState(() => injected ?? browserStorage())
  const [dismissed, setDismissed] = useState(
    () => storage !== null && loadFirstStepsDismissed(storage),
  )
  const dismiss = useCallback(() => {
    setDismissed(true)
    if (storage !== null) saveFirstStepsDismissed(storage)
  }, [storage])

  return { dismissed, dismiss }
}
