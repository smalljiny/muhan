// 이야기 소리의 상태 훅 — 켰는지를 저장소에서 복원하고, 켜져 있을 때만 소리를 내고 푼다(tell-sound 스펙 §3.2·§3.3).
import { useCallback, useEffect, useState } from 'react'

import { browserStorage, type BrowserStorage } from './browserStorage'
import { createTellSound } from './tellSound'
import { loadTellSound, saveTellSound } from './tellSoundStorage'

/** 브라우저가 소리를 풀어 주는 조작. 터치의 pointerdown은 조작으로 치지 않아 뒤따르는 것도 듣는다. */
const UNLOCK_EVENTS = ['pointerdown', 'pointerup', 'click', 'keydown'] as const

export interface TellSoundState {
  readonly on: boolean
  /** 켜면 바로 한 번 들려준다. 사람의 조작을 다루는 핸들러 안에서 부른다. */
  readonly choose: (on: boolean) => void
  /** 안 보는 사이에 이야기가 왔다. 꺼져 있으면 아무것도 하지 않는다. */
  readonly notify: () => void
}

/** 켰는지와 바꾸는 함수, 알리는 함수. 저장소는 마운트할 때 한 번 정하며, 주입하지 않으면 localStorage다. */
export function useTellSound(injected?: BrowserStorage): TellSoundState {
  const [storage] = useState(() => injected ?? browserStorage())
  const [sound] = useState(createTellSound)
  const [on, setOn] = useState(() => storage !== null && loadTellSound(storage))

  // 풀린 뒤에도 떼지 않는다. iOS는 도중에 다시 멈추므로 다음 누름에서 또 풀어야 한다.
  useEffect(() => {
    if (!on) return
    const { unlock } = sound
    UNLOCK_EVENTS.forEach((type) => document.addEventListener(type, unlock, { capture: true }))
    return () => {
      UNLOCK_EVENTS.forEach((type) => document.removeEventListener(type, unlock, { capture: true }))
    }
  }, [on, sound])

  const choose = useCallback(
    (next: boolean) => {
      setOn(next)
      if (storage !== null) saveTellSound(storage, next)
      if (next) sound.preview()
      else sound.cancelPreview()
    },
    [storage, sound],
  )

  const notify = useCallback(() => {
    if (on) sound.notify()
  }, [on, sound])

  return { on, choose, notify }
}
