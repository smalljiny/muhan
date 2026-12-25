// 명령 입력란 대기열 훅(command-aliases 스펙 §3.5·D12·OQ10) — commandQueue.ts 순수 상태에 타이머를 붙인다.
//
// - 대기열이 비고 타이머가 없을 때 들어온 줄은 즉시(동기로) 처리한다 — 줄임말이 아닌 줄은 지금과 같다.
// - 한 칸을 처리한 뒤 대기열이 남으면 ALIAS_SEGMENT_INTERVAL_MS 뒤에 다음 칸을 처리한다. 마지막 조각 뒤에
//   기다리던 사용자 줄도 한 간격 뒤에 처리한다(OQ10 — 원본은 대기열이 빈 다음 루프에서야 입력을 읽는다).
// - active가 false가 되면(연결 ready 아님·세션 단계 이탈) 남은 줄과 타이머를 버린다. 다시 true가 돼도 되살리지 않는다.
//   비활성 중 들어온 줄은 받지 않는다 — 단계 계약을 UI 조건에만 맡기지 않는다.
// - 기다리는 사용자 줄이 COMMAND_QUEUE_TYPED_MAX개면 새 줄을 받지 않고 onFull로 한 번 알린다. 먼저 친 줄은 밀어내지 않는다.
// - 받은 줄은 처리하기 전에 onAccept로 한 번 알린다. 차례를 기다리는 줄도 친 때에 알리고, 줄임말이 펼친 조각은
//   알리지 않는다.
// - aliases·onAccept·onFull·run·active는 ref로 최신 값을 읽어 submit 참조를 렌더 사이에 유지한다(커밋 직후 layout effect로 갱신).
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import type { AliasEntry } from 'shared/protocol'

import {
  ALIAS_SEGMENT_INTERVAL_MS,
  enqueueTyped,
  isTypedQueueFull,
  takeNext,
  type QueuedLine,
} from './commandQueue'

export interface CommandQueueOptions {
  readonly aliases: readonly AliasEntry[]
  readonly active: boolean
  readonly onAccept: (line: string) => void
  readonly onFull: () => void
  readonly run: (line: string) => void
}

export function useCommandQueue({
  aliases,
  active,
  onAccept,
  onFull,
  run,
}: CommandQueueOptions): (line: string) => void {
  const queueRef = useRef<readonly QueuedLine[]>([])
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const aliasesRef = useRef(aliases)
  const onAcceptRef = useRef(onAccept)
  const onFullRef = useRef(onFull)
  const runRef = useRef(run)
  const activeRef = useRef(active)

  useLayoutEffect(() => {
    aliasesRef.current = aliases
    onAcceptRef.current = onAccept
    onFullRef.current = onFull
    runRef.current = run
    activeRef.current = active
  }, [aliases, onAccept, onFull, run, active])

  // 맨 앞 한 칸을 처리하고, 남은 칸이 있으면 한 간격 뒤에 자신을 다시 부른다. 다음 타이머를 run보다 먼저
  // 걸어 run이 던져도 대기열이 멈추지 않는다.
  const processNext = useCallback(function processNext(): void {
    // 비활성 전환 커밋과 passive 정리 effect 사이에 타이머가 먼저 발화해도 조각을 실행하지 않는다.
    if (!activeRef.current) {
      queueRef.current = []
      timerRef.current = null
      return
    }
    timerRef.current = null
    const taken = takeNext(queueRef.current, aliasesRef.current)
    queueRef.current = taken.queue
    if (taken.queue.length > 0) {
      timerRef.current = setTimeout(processNext, ALIAS_SEGMENT_INTERVAL_MS)
    }
    if (taken.run !== null) runRef.current(taken.run)
  }, [])

  // 비활성 전환·언마운트 때 남은 줄과 타이머를 버린다(활성 중에는 cleanup이 돌지 않는다).
  useEffect(() => {
    return () => {
      queueRef.current = []
      if (timerRef.current !== null) clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }, [active])

  return useCallback(
    (line: string) => {
      if (!activeRef.current) return
      if (isTypedQueueFull(queueRef.current)) {
        onFullRef.current()
        return
      }
      onAcceptRef.current(line)
      queueRef.current = enqueueTyped(queueRef.current, line)
      if (timerRef.current === null) processNext()
    },
    [processNext],
  )
}
