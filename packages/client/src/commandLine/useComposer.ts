// composer 훅(post-office-mail 계획 Story 9 T9.2, 스펙 §3.6·D6, OQ4·OQ6) — composer.ts 순수 상태기계를 React에 잇는다.
//
// - 시작 이벤트는 WsClient 스냅샷의 이벤트 로그(`LoggedEvent.seq`)에서 읽는다. 커서는 첫 렌더의 최대 seq에서
//   시작하므로 마운트 전에 이미 로그에 있던 시작 이벤트는 재생하지 않는다. wsClient.ts는 바꾸지 않는다(결정 4).
// - resetKey(연결 상태·세션 단계·캐릭터)가 바뀌면 모은 줄을 버리고 idle로 돌아간다.
// - submitLine은 feedLine 결과의 effect를 차례로 send·notice로 실행한다. 확정 뒤 서버 거부는 초안을 되살리지 않는다(OQ4).
// - 활성 중 입력란 줄이 별칭 확장·명령 대기열을 거치지 않게 하는 일은 호출자(App)가 `active`로 고른다(OQ6).
// - 상태의 단일 출처는 ref다. 렌더 사이에 줄이 연달아 들어와도 직전 결과 위에 쌓는다.
import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import type { ClientCommand } from 'shared/protocol'

import type { LoggedEvent } from '../transport/wsClient'
import {
  composerHint,
  composerPrompt,
  feedLine,
  resetComposer,
  startComposer,
  type ComposerState,
} from './composer'

export interface ComposerHookOptions {
  readonly events: readonly LoggedEvent[]
  readonly resetKey: string
  readonly send: (command: ClientCommand) => void
  readonly notice: (message: string) => void
}

export interface ComposerHook {
  readonly active: boolean
  readonly prompt: string
  readonly hint: string
  readonly submitLine: (line: string) => void
}

function maxSeq(events: readonly LoggedEvent[]): number {
  return events.reduce((max, logged) => Math.max(max, logged.seq), -1)
}

export function useComposer({ events, resetKey, send, notice }: ComposerHookOptions): ComposerHook {
  const [state, setState] = useState<ComposerState>(resetComposer)
  const stateRef = useRef(state)
  const cursorRef = useRef<number | null>(null)
  if (cursorRef.current === null) cursorRef.current = maxSeq(events)
  const resetKeyRef = useRef(resetKey)

  const commit = useCallback((next: ComposerState) => {
    if (next === stateRef.current) return
    stateRef.current = next
    setState(next)
  }, [])

  // 초기화와 시작 이벤트 처리를 한 effect에서 한다. resetKey가 바뀐 커밋에서는 커서를 그때 로그 끝으로 옮기고
  // 그 커밋의 이벤트를 넣지 않는다 — 끊기기 전에 온 쓰기 허락이 같은 렌더에 묶여 와도 composer를 다시 열지 않는다.
  // 커서 뒤 이벤트만 순서대로 넣는다. 커서를 먼저 옮겨 StrictMode 이중 effect에서도 한 번만 처리한다.
  // layout effect여야 한다 — 쓰기 허락이 담긴 커밋 안에서 활성이 되어, 줄임말 타이머가 그 사이에 끼어
  // 남은 조각을 명령으로 실행하지 못한다(useCommandQueue의 active가 같은 화면 갱신에서 꺼진다).
  useLayoutEffect(() => {
    if (resetKeyRef.current !== resetKey) {
      resetKeyRef.current = resetKey
      cursorRef.current = maxSeq(events)
      commit(resetComposer())
      return
    }
    let next = stateRef.current
    for (const logged of events) {
      if (logged.seq <= (cursorRef.current ?? -1)) continue
      cursorRef.current = logged.seq
      next = startComposer(next, logged.event)
    }
    commit(next)
  }, [events, resetKey, commit])

  const submitLine = useCallback(
    (line: string) => {
      const step = feedLine(stateRef.current, line)
      commit(step.state)
      for (const effect of step.effects) {
        if (effect.kind === 'send') send(effect.command)
        else notice(effect.message)
      }
    },
    [send, notice, commit],
  )

  return {
    active: state.kind !== 'idle',
    prompt: composerPrompt(state),
    hint: composerHint(state),
    submitLine,
  }
}
