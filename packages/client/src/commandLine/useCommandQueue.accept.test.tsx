import { act, renderHook } from '@testing-library/react'
import type { AliasEntry } from 'shared/protocol'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useCommandQueue } from './useCommandQueue'

// 대기열이 줄을 받을 때 알리는 콜백(web-client-command-log 스펙 §3.2) — 친 줄마다 한 번, 처리보다 먼저 부른다.

const ALIASES: AliasEntry[] = [{ name: 'ㅅ', body: '하나;둘' }]

function setup(active: boolean) {
  const calls: string[] = []
  const hook = renderHook(
    (props: { active: boolean }) =>
      useCommandQueue({
        aliases: ALIASES,
        active: props.active,
        onAccept: (line) => calls.push(`받음 ${line}`),
        onFull: () => {},
        run: (line) => calls.push(`처리 ${line}`),
      }),
    { initialProps: { active } },
  )
  const submit = (line: string) => act(() => hook.result.current(line))
  const advance = (ms: number) =>
    act(() => {
      vi.advanceTimersByTime(ms)
    })
  return { calls, submit, advance }
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('useCommandQueue onAccept', () => {
  it('줄을 처리하기 전에 친 그대로 한 번 부른다', () => {
    const { calls, submit } = setup(true)

    submit('  쥐  공격 ')

    expect(calls).toEqual(['받음   쥐  공격 ', '처리   쥐  공격 '])
  })

  it('줄임말은 친 글로 한 번만 부르고 조각에는 부르지 않는다', () => {
    const { calls, submit, advance } = setup(true)

    submit('ㅅ')
    advance(1000)

    expect(calls).toEqual(['받음 ㅅ', '처리 하나', '처리 둘'])
  })

  it('조각을 기다리는 사이에 친 줄은 차례가 오기 전, 받을 때 부른다', () => {
    const { calls, submit, advance } = setup(true)

    submit('ㅅ')
    submit('북')
    expect(calls).toEqual(['받음 ㅅ', '처리 하나', '받음 북'])

    advance(1000)
    expect(calls).toEqual(['받음 ㅅ', '처리 하나', '받음 북', '처리 둘', '처리 북'])
  })

  it('비활성이면 부르지 않는다', () => {
    const { calls, submit } = setup(false)

    submit('북')

    expect(calls).toEqual([])
  })
})
