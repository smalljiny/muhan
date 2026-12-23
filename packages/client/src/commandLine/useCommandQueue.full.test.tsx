import { act, renderHook } from '@testing-library/react'
import { useLayoutEffect } from 'react'
import { ALIAS_SEGMENT_MAX, type AliasEntry } from 'shared/protocol'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ALIAS_SEGMENT_INTERVAL_MS } from './commandQueue'
import { useCommandQueue } from './useCommandQueue'

// 대기열이 가득 찼을 때의 훅(alias-followups 스펙 §3.1) — 넘친 줄은 받지 않고 onFull로 한 번 알린다.

const ALIASES: AliasEntry[] = [
  { name: 'ㅅ', body: '하나;둘' },
  { name: 'ㄱ', body: Array(ALIAS_SEGMENT_MAX).fill('조각').join(';') },
]

function setup() {
  const onAccept = vi.fn<(line: string) => void>()
  const run = vi.fn<(line: string) => void>()
  const onFull = vi.fn<() => void>()
  const hook = renderHook(
    (props: { onFull: () => void }) =>
      useCommandQueue({ aliases: ALIASES, active: true, onAccept, run, ...props }),
    { initialProps: { onFull } },
  )
  const submit = (line: string) => act(() => hook.result.current(line))
  const submitMany = (count: number) => {
    for (let n = 1; n <= count; n += 1) submit(`줄${n}`)
  }
  const advance = (ms: number) =>
    act(() => {
      vi.advanceTimersByTime(ms)
    })
  return { onAccept, run, onFull, hook, submit, submitMany, advance }
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('useCommandQueue onFull', () => {
  it('기다리는 줄을 스무 개까지 받고 스물한 번째는 onFull만 한 번 부른다', () => {
    const { onAccept, run, onFull, submit, submitMany, advance } = setup()

    submit('ㅅ')
    submitMany(20)
    expect(onAccept).toHaveBeenCalledTimes(21)
    expect(onFull).not.toHaveBeenCalled()

    submit('넘친 줄')
    expect(onFull).toHaveBeenCalledTimes(1)
    expect(onAccept).toHaveBeenCalledTimes(21)
    expect(onAccept).not.toHaveBeenCalledWith('넘친 줄')

    advance(ALIAS_SEGMENT_INTERVAL_MS * 30)
    expect(run).toHaveBeenCalledTimes(22)
    expect(run).toHaveBeenLastCalledWith('줄20')
  })

  it('조각이 나가도 받지 않고, 기다리던 줄이 하나 나가면 다시 하나 받는다', () => {
    const { onAccept, run, onFull, submit, submitMany, advance } = setup()
    submit('ㅅ')
    submitMany(20)

    advance(ALIAS_SEGMENT_INTERVAL_MS)
    expect(run).toHaveBeenLastCalledWith('둘')
    submit('아직')
    expect(onFull).toHaveBeenCalledTimes(1)

    advance(ALIAS_SEGMENT_INTERVAL_MS)
    expect(run).toHaveBeenLastCalledWith('줄1')
    submit('이제')
    expect(onAccept).toHaveBeenLastCalledWith('이제')
    expect(onFull).toHaveBeenCalledTimes(1)

    submit('또')
    expect(onFull).toHaveBeenCalledTimes(2)
  })

  it('예순네 조각 줄임말이 도는 동안에도 조각을 세지 않고 스무 줄을 받는다', () => {
    const { onAccept, onFull, submit, submitMany } = setup()

    submit('ㄱ')
    submitMany(20)
    expect(onAccept).toHaveBeenCalledTimes(21)
    expect(onFull).not.toHaveBeenCalled()

    submit('넘친 줄')
    expect(onFull).toHaveBeenCalledTimes(1)
  })

  it('onFull이 바뀌어도 submit 참조는 그대로이고 최신 onFull을 부른다', () => {
    const { onFull, hook, submit, submitMany } = setup()
    submit('ㅅ')
    submitMany(20)
    const first = hook.result.current
    const latest = vi.fn<() => void>()

    hook.rerender({ onFull: latest })
    expect(hook.result.current).toBe(first)
    submit('넘친 줄')

    expect(latest).toHaveBeenCalledTimes(1)
    expect(onFull).not.toHaveBeenCalled()
  })

  it('가득 찬 채 비활성이 되면 onFull을 부르지 않는다', () => {
    const onAccept = vi.fn<(line: string) => void>()
    const onFull = vi.fn<() => void>()
    // 훅 뒤에 선언한 layout effect는 비활성이 반영된 뒤, 정리 effect가 대기열을 비우기 전에 돈다.
    const hook = renderHook(
      ({ active }: { active: boolean }) => {
        const submitLine = useCommandQueue({
          aliases: ALIASES,
          active,
          onAccept,
          onFull,
          run: () => {},
        })
        useLayoutEffect(() => {
          if (!active) submitLine('넘친 줄')
        }, [active, submitLine])
        return submitLine
      },
      { initialProps: { active: true } },
    )
    act(() => {
      hook.result.current('ㅅ')
      for (let n = 1; n <= 20; n += 1) hook.result.current(`줄${n}`)
    })
    expect(onAccept).toHaveBeenCalledTimes(21)

    hook.rerender({ active: false })

    expect(onFull).not.toHaveBeenCalled()
    expect(onAccept).toHaveBeenCalledTimes(21)
  })
})
