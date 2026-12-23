import { act, renderHook } from '@testing-library/react'
import { useLayoutEffect } from 'react'
import type { AliasEntry } from 'shared/protocol'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useCommandQueue } from './useCommandQueue'

// 명령 대기열 훅의 시각 규칙(command-aliases Story 8, D12·OQ10) — 가짜 시계로 조각 간격과 대기 사용자 줄의
// 실행 시점, active 해제·언마운트 정리를 본다.

const THREE: AliasEntry[] = [{ name: 'ㅅ', body: '하나;둘;셋' }]

const noop = () => {}

interface Props {
  aliases: readonly AliasEntry[]
  active: boolean
}

function setup(initial: Props) {
  const run = vi.fn<(line: string) => void>()
  const hook = renderHook(
    (props: Props) => useCommandQueue({ ...props, onAccept: noop, onFull: noop, run }),
    { initialProps: initial },
  )
  const submit = (line: string) =>
    act(() => {
      hook.result.current(line)
    })
  const advance = (ms: number) =>
    act(() => {
      vi.advanceTimersByTime(ms)
    })
  const ran = () => run.mock.calls.map((call) => call[0])
  return { run, hook, submit, advance, ran }
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('useCommandQueue', () => {
  it('빈 대기열의 사용자 줄은 타이머 진행 없이 동기로 한 번 실행한다', () => {
    const { submit, ran } = setup({ aliases: [], active: true })

    submit('북')

    expect(ran()).toEqual(['북'])
    expect(vi.getTimerCount()).toBe(0)
  })

  it('3조각 줄임말은 t=0·100·200에 하나씩 실행한다', () => {
    const { submit, advance, ran } = setup({ aliases: THREE, active: true })

    submit('ㅅ')
    expect(ran()).toEqual(['하나'])
    advance(99)
    expect(ran()).toEqual(['하나'])
    advance(1)
    expect(ran()).toEqual(['하나', '둘'])
    advance(100)
    expect(ran()).toEqual(['하나', '둘', '셋'])
    expect(vi.getTimerCount()).toBe(0)
  })

  it('OQ10 — t=50에 친 줄은 마지막 조각(t=200) 뒤 100ms인 t=300에 실행한다', () => {
    const { submit, advance, ran } = setup({ aliases: THREE, active: true })

    submit('ㅅ')
    advance(50)
    submit('북')
    expect(ran()).toEqual(['하나'])
    advance(150) // t=200
    expect(ran()).toEqual(['하나', '둘', '셋'])
    advance(99) // t=299
    expect(ran()).toEqual(['하나', '둘', '셋'])
    advance(1) // t=300
    expect(ran()).toEqual(['하나', '둘', '셋', '북'])
  })

  it('대기열이 빈 뒤 t=250에 친 줄은 즉시 실행한다', () => {
    const { submit, advance, ran } = setup({ aliases: THREE, active: true })

    submit('ㅅ')
    advance(250)
    submit('북')

    expect(ran()).toEqual(['하나', '둘', '셋', '북'])
  })

  it('대기 사용자 줄이 줄임말이면 그 차례에 첫 조각, 다음 조각은 100ms 뒤에 실행한다', () => {
    const aliases: AliasEntry[] = [
      { name: 'ㅅ', body: '하나;둘' },
      { name: 'ㅁ', body: '동;서' },
    ]
    const { submit, advance, ran } = setup({ aliases, active: true })

    submit('ㅅ')
    submit('ㅁ')
    expect(ran()).toEqual(['하나'])
    advance(100)
    expect(ran()).toEqual(['하나', '둘'])
    advance(100)
    expect(ran()).toEqual(['하나', '둘', '동'])
    advance(99)
    expect(ran()).toEqual(['하나', '둘', '동'])
    advance(1)
    expect(ran()).toEqual(['하나', '둘', '동', '서'])
  })

  it('줄임말 표는 차례가 온 시점의 최신 값을 쓴다', () => {
    const { submit, advance, ran, hook } = setup({ aliases: THREE, active: true })

    submit('ㅅ')
    submit('ㅁ')
    hook.rerender({ aliases: [...THREE, { name: 'ㅁ', body: '남' }], active: true })
    advance(300)

    expect(ran()).toEqual(['하나', '둘', '셋', '남'])
  })

  it('active가 false가 되면 남은 줄과 타이머를 비우고 다시 true가 돼도 되살리지 않는다', () => {
    const { submit, advance, ran, hook } = setup({ aliases: THREE, active: true })

    submit('ㅅ')
    submit('북')
    hook.rerender({ aliases: THREE, active: false })
    advance(1000)
    expect(ran()).toEqual(['하나'])
    expect(vi.getTimerCount()).toBe(0)

    hook.rerender({ aliases: THREE, active: true })
    advance(1000)
    expect(ran()).toEqual(['하나'])

    submit('남')
    expect(ran()).toEqual(['하나', '남'])
  })

  it('비활성 전환 커밋 뒤 정리 effect보다 타이머가 먼저 발화해도 조각을 실행하지 않는다', () => {
    const run = vi.fn<(line: string) => void>()
    // 훅 뒤에 선언한 layout effect는 훅의 layout effect(ref 갱신) 다음, passive 정리 effect 전에 돈다.
    // 그 자리에서 타이머를 발화시켜 커밋과 정리 사이에 만료된 타이머를 재현한다.
    const hook = renderHook(
      (props: Props & { fire: boolean }) => {
        const submit = useCommandQueue({
          aliases: props.aliases,
          active: props.active,
          onAccept: noop,
          onFull: noop,
          run,
        })
        useLayoutEffect(() => {
          if (props.fire) vi.advanceTimersByTime(100)
        }, [props.fire])
        return submit
      },
      { initialProps: { aliases: THREE, active: true, fire: false } },
    )
    act(() => {
      hook.result.current('ㅅ')
    })
    hook.rerender({ aliases: THREE, active: false, fire: true })
    expect(run.mock.calls.map((call) => call[0])).toEqual(['하나'])
    expect(vi.getTimerCount()).toBe(0)
  })

  it('비활성 중 들어온 줄은 실행하지도 쌓지도 않는다', () => {
    const { hook, submit, advance, ran } = setup({ aliases: THREE, active: false })
    submit('ㅅ')
    advance(500)
    hook.rerender({ aliases: THREE, active: true })
    advance(500)
    expect(ran()).toEqual([])
  })

  it('조각이 0개인 줄임말 뒤에 기다리던 줄은 한 간격 뒤에 실행한다', () => {
    const { submit, advance, ran } = setup({
      aliases: [...THREE, { name: 'ㅂ', body: ';' }],
      active: true,
    })
    submit('ㅅ')
    submit('ㅂ')
    submit('북')
    advance(200)
    expect(ran()).toEqual(['하나', '둘', '셋'])
    advance(100)
    expect(ran()).toEqual(['하나', '둘', '셋'])
    advance(100)
    expect(ran()).toEqual(['하나', '둘', '셋', '북'])
  })

  it('언마운트하면 타이머를 정리한다', () => {
    const { submit, advance, ran, hook } = setup({ aliases: THREE, active: true })

    submit('ㅅ')
    hook.unmount()
    expect(vi.getTimerCount()).toBe(0)
    advance(1000)

    expect(ran()).toEqual(['하나'])
  })

  it('submit 함수는 렌더 사이에 같은 참조를 유지한다', () => {
    const { hook } = setup({ aliases: [], active: true })
    const first = hook.result.current

    hook.rerender({ aliases: THREE, active: true })

    expect(hook.result.current).toBe(first)
  })
})
