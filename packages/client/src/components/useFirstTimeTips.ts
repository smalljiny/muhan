// 처음 생긴 일의 안내를 로그에 적는다. 무엇이 처음 생긴 일인지는 firstTimeTips가 정한다.
// - 판정한 마지막 기록 번호(seq)를 적어 두고 그 뒤에 온 이벤트만 한 번 본다. 상한으로 앞이 빠지면 배열의 자리는 밀린다.
//   안내를 적어 다시 그리거나 채널 표시나 배치를 바꿔도 지난 이벤트를 다시 판정하지 않는다.
// - 글은 적을 때의 배치로 고른다. 적은 글은 기록이라 뒤에 배치가 바뀌어도 그대로다.
// - 본 종류는 저장소와 따로 메모리에도 둔다. 저장소를 못 쓰면 새로 고칠 때까지만 기억한다.
import { useEffect, useRef, useState } from 'react'

import type { LoggedEvent, TipKind } from '../transport/wsClient'
import { browserStorage, type BrowserStorage } from './browserStorage'
import { newTipKinds, TIPS } from './firstTimeTips'
import { loadSeenTips, saveSeenTips } from './firstTimeTipsStorage'
import type { ChatStreamChannel } from './streamChannel'

interface FirstTimeTipsInput {
  readonly events: readonly LoggedEvent[]
  /** 채널 표시에서 끈 채널. */
  readonly hidden: ReadonlySet<ChatStreamChannel>
  /** 터치 배치인지. */
  readonly touch: boolean
  /** 안내를 로그에 적는다. */
  readonly log: (kind: TipKind, text: string) => void
}

/** judgedSeq 뒤에 온 이벤트. 줄이 올 때마다 부르므로 새로 온 기록만 뒤에서부터 본다. */
function eventsAfter(events: readonly LoggedEvent[], judgedSeq: number): readonly LoggedEvent[] {
  let from = events.length
  while (from > 0 && (events[from - 1]?.seq ?? judgedSeq) > judgedSeq) from -= 1
  return events.slice(from)
}

/** 저장소는 마운트할 때 한 번 정하며, 주입하지 않으면 localStorage다. */
export function useFirstTimeTips(
  { events, hidden, touch, log }: FirstTimeTipsInput,
  injected?: BrowserStorage,
): void {
  const [storage] = useState(() => injected ?? browserStorage())
  const [initiallySeen] = useState<ReadonlySet<TipKind>>(
    () => new Set(storage === null ? [] : loadSeenTips(storage)),
  )
  const seenRef = useRef(initiallySeen)
  /** 어디까지 판정했는지. */
  const judgedSeqRef = useRef(-1)

  useEffect(() => {
    const kinds = newTipKinds(eventsAfter(events, judgedSeqRef.current), seenRef.current, hidden)
    judgedSeqRef.current = events.at(-1)?.seq ?? judgedSeqRef.current
    if (kinds.length === 0) return
    // log가 바로 다시 그리게 하므로 먼저 기억한다.
    seenRef.current = new Set([...seenRef.current, ...kinds])
    if (storage !== null) saveSeenTips(storage, kinds)
    for (const kind of kinds) log(kind, touch ? TIPS[kind].touchText : TIPS[kind].text)
  }, [events, hidden, touch, log, storage])
}
