// composer 훅(post-office-mail 계획 Story 9 T9.2, 스펙 §3.6·D6, OQ4·OQ6) — composer.ts 순수 상태기계를 React에 잇는다.
//
// - 시작 이벤트는 WsClient 스냅샷의 이벤트 로그(`LoggedEvent.seq`)에서 읽는다. 커서는 첫 렌더의 최대 seq에서
//   시작하므로 마운트 전에 이미 로그에 있던 시작 이벤트는 재생하지 않는다.
// - 로그는 seq가 늘어나는 순서라, 끝에서 커서까지만 거슬러 읽는다. 이미 본 이벤트는 다시 읽지 않는다(#356).
// - resetKey(연결 상태·세션 단계·캐릭터)가 바뀌면 쓰던 것을 버리고 idle로 돌아간다.
// - 편지와 게시글은 draft로 내고 쓰는 글은 글쓰기 칸이 든다. key가 바뀌면 칸을 새로 만들어 쓰던 글을 버린다.
// - submitLine·sendDraft·cancelDraft는 결과의 effect를 차례로 send·notice·log로 실행한다. 끝난 초안을 또 보내거나
//   그만둬도 아무 일이 없다. 확정 뒤 서버 거부는 초안을 되살리지 않는다(OQ4).
// - 활성 중 입력란 줄이 별칭 확장·명령 대기열을 거치지 않게 하는 일은 호출자(App)가 `active`로 고른다(OQ6).
// - 상태의 단일 출처는 ref다. 렌더 사이에 줄이 연달아 들어와도 직전 결과 위에 쌓는다.
import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import type { ClientCommand } from 'shared/protocol'

import type { LoggedEvent } from '../transport/wsClient'
import type { Draft } from './composeDraft'
import {
  cancelDraft as cancelDraftOf,
  composerHint,
  composerPrompt,
  feedLine,
  isDraftState,
  resetComposer,
  sendDraft as sendDraftOf,
  startComposer,
} from './composer'
import type { ComposerState, ComposerStep, DraftComposerState } from './composerState'

export interface ComposerHookOptions {
  readonly events: readonly LoggedEvent[]
  readonly resetKey: string
  readonly send: (command: ClientCommand) => void
  readonly notice: (message: string) => void
  /** 로그에 한 줄을 남긴다. 없으면 남기지 않는다. */
  readonly log?: (message: string) => void
}

/** 열린 초안. key는 초안을 연 쓰기 허락마다 다르다. 게시글을 쓰는 중에 또 온 게시글 허락은 초안을 새로 열지 않는다. */
export type OpenDraft = DraftComposerState & { readonly key: number }

export interface ComposerHook {
  readonly active: boolean
  readonly prompt: string
  readonly hint: string
  readonly submitLine: (line: string) => void
  /** 편지나 게시글을 쓰는 중이면 그 초안, 아니면 null이다. */
  readonly draft: OpenDraft | null
  readonly sendDraft: (draft: Draft) => void
  readonly cancelDraft: () => void
}

/** 상태와, 그것을 연 이벤트의 seq. */
interface Opened {
  readonly state: ComposerState
  readonly seq: number
}

function lastSeq(events: readonly LoggedEvent[]): number {
  return events.at(-1)?.seq ?? -1
}

/** 커서 뒤의 이벤트. 끝에서 거슬러 가 커서를 만나면 멈춘다. */
function eventsAfter(events: readonly LoggedEvent[], cursor: number): readonly LoggedEvent[] {
  let start = events.length
  while (start > 0 && (events[start - 1]?.seq ?? cursor) > cursor) start -= 1
  return events.slice(start)
}

export function useComposer({
  events,
  resetKey,
  send,
  notice,
  log,
}: ComposerHookOptions): ComposerHook {
  const [{ state, seq }, setOpened] = useState<Opened>(() => ({ state: resetComposer(), seq: -1 }))
  const stateRef = useRef(state)
  const cursorRef = useRef<number | null>(null)
  if (cursorRef.current === null) cursorRef.current = lastSeq(events)
  const resetKeyRef = useRef(resetKey)

  // openedBy는 next를 연 이벤트다. 열린 채 상태만 바뀌면 없다.
  const commit = useCallback((next: ComposerState, openedBy?: number) => {
    if (next === stateRef.current) return
    stateRef.current = next
    setOpened((previous) => ({ state: next, seq: openedBy ?? previous.seq }))
  }, [])

  // 초기화와 시작 이벤트 처리를 한 effect에서 한다. resetKey가 바뀐 커밋에서는 커서를 그때 로그 끝으로 옮기고
  // 그 커밋의 이벤트를 넣지 않는다 — 끊기기 전에 온 쓰기 허락이 같은 렌더에 묶여 와도 composer를 다시 열지 않는다.
  // 커서 뒤 이벤트만 순서대로 넣는다. 커서를 먼저 옮겨 StrictMode 이중 effect에서도 한 번만 처리한다.
  // layout effect여야 한다 — 쓰기 허락이 담긴 커밋 안에서 활성이 되어, 줄임말 타이머가 그 사이에 끼어
  // 남은 조각을 명령으로 실행하지 못한다(useCommandQueue의 active가 같은 화면 갱신에서 꺼진다).
  useLayoutEffect(() => {
    if (resetKeyRef.current !== resetKey) {
      resetKeyRef.current = resetKey
      cursorRef.current = lastSeq(events)
      commit(resetComposer())
      return
    }
    for (const logged of eventsAfter(events, cursorRef.current ?? -1)) {
      cursorRef.current = logged.seq
      commit(startComposer(stateRef.current, logged.event), logged.seq)
    }
  }, [events, resetKey, commit])

  const apply = useCallback(
    (step: ComposerStep) => {
      commit(step.state)
      for (const effect of step.effects) {
        if (effect.kind === 'send') send(effect.command)
        else if (effect.kind === 'log') log?.(effect.message)
        else notice(effect.message)
      }
    },
    [send, notice, log, commit],
  )
  const submitLine = useCallback((line: string) => apply(feedLine(stateRef.current, line)), [apply])
  const sendDraft = useCallback(
    (draft: Draft) => apply(sendDraftOf(stateRef.current, draft)),
    [apply],
  )
  const cancelDraft = useCallback(() => apply(cancelDraftOf(stateRef.current)), [apply])

  return {
    active: state.kind !== 'idle',
    prompt: composerPrompt(state),
    hint: composerHint(state),
    submitLine,
    draft: isDraftState(state) ? { ...state, key: seq } : null,
    sendDraft,
    cancelDraft,
  }
}
