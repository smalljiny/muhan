// 안 본 이야기를 세고 문서 제목에 적고, 새로 더해질 때 부르는 쪽에 알린다. 무엇을 세는지는 unseenTells가 정한다.
// - 판정은 커밋마다 layout effect에서 한다. 스크롤 칸은 그보다 먼저, 같은 커밋 안에서 바닥을 떠났는지를 알린다.
//   그 값은 렌더한 상태에 아직 없으므로 ref로 읽는다. 의존성을 두면 ref의 변화를 놓치므로 두지 않는다.
//   새로 온 기록만 보고, 안 본 것이 바뀔 때만 상태를 바꾸므로 로그를 다시 그리는 일은 드물다.
// - 마운트할 때 로그에 있던 이야기는 세지 않는다.
// - 제목에는 이번에 문서가 가려진 뒤에 온 것만 적는다.
// - 알림은 한 커밋에 여럿이 더해져도 한 번이다. 이야기 채널을 끈 동안에는 세기만 하고 알리지 않으며, 다시 켜도 이미
//   판정한 이야기라 알리지 않는다.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { RefObject } from 'react'

import type { LoggedEvent } from '../transport/wsClient'
import type { LogTab } from './logCategory'
import type { ChatStreamChannel } from './streamChannel'
import { nextUnseenTells, titlePrefix } from './unseenTells'

interface UnseenTellsInput {
  readonly events: readonly LoggedEvent[]
  /** events의 상한에 밀려난 대화. */
  readonly olderChat: readonly LoggedEvent[]
  readonly tab: LogTab
  /** 채널 표시에서 끈 채널. */
  readonly hidden: ReadonlySet<ChatStreamChannel>
  /** 스크롤 칸이 마지막으로 알린 leftAt. 바뀌면 부르는 쪽이 다시 그려야 다시 판정한다. */
  readonly leftAtRef: RefObject<number | null>
  /** 안 본 이야기가 새로 더해졌다. */
  readonly onUnseenTell?: () => void
}

interface UnseenTells {
  readonly seqs: readonly number[]
  /** 문서가 가려질 때까지 판정한 마지막 기록 번호. 문서가 보이면 null이다. */
  readonly hiddenAfter: number | null
}

const NONE: UnseenTells = { seqs: [], hiddenAfter: null }

function subscribeVisibility(onChange: () => void): () => void {
  document.addEventListener('visibilitychange', onChange)
  return () => document.removeEventListener('visibilitychange', onChange)
}

const isDocumentVisible = () => document.visibilityState === 'visible'

/** 문서 제목 앞에 prefix를 붙이고, 바뀌거나 사라지면 원래 제목으로 되돌린다. */
function useTitlePrefix(prefix: string): void {
  useEffect(() => {
    if (prefix === '') return
    const original = document.title
    document.title = `${prefix}${original}`
    return () => {
      document.title = original
    }
  }, [prefix])
}

/** 탭에 나타낼 안 본 이야기의 수. 이야기 채널을 껐으면 0이고, 세는 것은 이어 간다. */
export function useUnseenTells({
  events,
  olderChat,
  tab,
  hidden,
  leftAtRef,
  onUnseenTell,
}: UnseenTellsInput): number {
  const visible = useSyncExternalStore(subscribeVisibility, isDocumentVisible)
  const tellHidden = hidden.has('tell')
  const [unseen, setUnseen] = useState(NONE)
  /** 어디까지 판정했는지. */
  const judgedSeqRef = useRef(events.at(-1)?.seq ?? -1)

  useLayoutEffect(() => {
    const judgedSeq = judgedSeqRef.current
    const shown = tab === 'all' || tab === 'chat'
    const watching = visible && shown && leftAtRef.current === null && !tellHidden
    const seqs = nextUnseenTells(unseen.seqs, events, judgedSeq, { watching, tab }, olderChat)
    const hiddenAfter = visible ? null : (unseen.hiddenAfter ?? judgedSeq)
    judgedSeqRef.current = events.at(-1)?.seq ?? judgedSeq
    if (seqs !== unseen.seqs || hiddenAfter !== unseen.hiddenAfter) {
      setUnseen({ seqs, hiddenAfter })
    }
    // 새로 더해진 것은 끝에 차례로 붙고, 그 앞의 것은 모두 judgedSeq까지다.
    if (!tellHidden && (seqs.at(-1) ?? -1) > judgedSeq) onUnseenTell?.()
  })

  const { seqs, hiddenAfter } = unseen
  const sinceHidden =
    tellHidden || hiddenAfter === null ? 0 : seqs.filter((seq) => seq > hiddenAfter).length
  useTitlePrefix(titlePrefix(sinceHidden))
  return tellHidden ? 0 : seqs.length
}
