// 채널 표시 상태 훅 — 끈 채팅 채널을 저장소에서 복원하고 토글할 때마다 저장한다
// (chat-channel-stream-filter 스펙 §3.1·§3.4).
import { useCallback, useRef, useState } from 'react'

import { browserStorage, type BrowserStorage } from './browserStorage'
import { loadHiddenChannels, saveHiddenChannels } from './channelFilterStorage'
import type { ChatStreamChannel } from './streamChannel'

export interface ChannelFilterState {
  readonly hidden: ReadonlySet<ChatStreamChannel>
  readonly toggle: (id: ChatStreamChannel) => void
}

/** 끈 채널 집합과 토글 함수. 저장소는 마운트할 때 한 번 정하며, 주입하지 않으면 localStorage다. */
export function useChannelFilter(injected?: BrowserStorage): ChannelFilterState {
  const [storage] = useState(() => injected ?? browserStorage())
  const [hidden, setHidden] = useState<ReadonlySet<ChatStreamChannel>>(() =>
    storage === null ? new Set() : loadHiddenChannels(storage),
  )
  // 최신 집합을 ref에 두고 toggle 안에서만 읽고 써서, updater에 저장을 넣지 않고도 연속 토글을 잃지 않는다.
  const latest = useRef(hidden)

  const toggle = useCallback(
    (id: ChatStreamChannel) => {
      const next = new Set(latest.current)
      if (!next.delete(id)) next.add(id)
      latest.current = next
      setHidden(next)
      if (storage !== null) saveHiddenChannels(storage, next)
    },
    [storage],
  )

  return { hidden, toggle }
}
