import { act, renderHook } from '@testing-library/react'
import { StrictMode, type ReactNode } from 'react'
import type { ClientCommand, ServerEvent } from 'shared/protocol'
import { describe, expect, it, vi } from 'vitest'

import type { LoggedEvent } from '../transport/wsClient'
import { useComposer, type ComposerHookOptions } from './useComposer'

// composer 훅(post-office-mail 계획 Story 9 T9.1, OQ4·OQ6) — 이벤트 로그의 새 seq 시작 이벤트로 composer를 열고,
// resetKey 변화로 초기화하며, 입력란 줄의 effect를 send·notice로 실행한다.

const COMPOSING: ServerEvent = { type: 'mail:composing', recipient: '철수' }
const NOT_START: ServerEvent = { type: 'mail:sent' }

function logged(seq: number, event: ServerEvent): LoggedEvent {
  return { seq, event }
}

interface Props {
  events: readonly LoggedEvent[]
  resetKey: string
}

function setup(initial: Props, wrapper?: (props: { children: ReactNode }) => ReactNode) {
  const send = vi.fn<(command: ClientCommand) => void>()
  const notice = vi.fn<(message: string) => void>()
  const hook = renderHook(
    (props: Props) => {
      const options: ComposerHookOptions = { ...props, send, notice }
      return useComposer(options)
    },
    { initialProps: initial, wrapper },
  )
  return { ...hook, send, notice }
}

describe('useComposer', () => {
  it('마운트 때 이미 로그에 있던 mail:composing은 재생하지 않는다', () => {
    const { result } = setup({ events: [logged(0, COMPOSING)], resetKey: 'a' })

    expect(result.current.active).toBe(false)
    expect(result.current.prompt).toBe('')
    expect(result.current.hint).toBe('')
  })

  it('새 seq의 mail:composing이면 활성이 되고 자리표시 "-: "와 힌트를 낸다', () => {
    const { result, rerender } = setup({ events: [logged(0, NOT_START)], resetKey: 'a' })

    rerender({ events: [logged(0, NOT_START), logged(1, COMPOSING)], resetKey: 'a' })

    expect(result.current.active).toBe(true)
    expect(result.current.prompt).toBe('-: ')
    expect(result.current.hint).toBe('철수에게 편지를 쓰는 중 (0/40줄)')
  })

  it('줄을 모으는 동안 송신하지 않고, `.`에서 mail:send 하나를 보낸 뒤 비활성이 된다', () => {
    const { result, rerender, send } = setup({ events: [], resetKey: 'a' })
    rerender({ events: [logged(0, COMPOSING)], resetKey: 'a' })

    act(() => result.current.submitLine('안녕'))
    expect(result.current.prompt).toBe(': ')
    expect(result.current.hint).toBe('철수에게 편지를 쓰는 중 (1/40줄)')
    expect(send).not.toHaveBeenCalled()

    act(() => result.current.submitLine('.'))
    expect(send).toHaveBeenCalledTimes(1)
    expect(send).toHaveBeenCalledWith({ type: 'mail:send', recipient: '철수', lines: ['안녕'] })
    expect(result.current.active).toBe(false)
    expect(result.current.prompt).toBe('')
  })

  it('같은 로그로 다시 렌더해도 다시 시작하지 않는다(모은 줄 유지)', () => {
    const { result, rerender } = setup({ events: [], resetKey: 'a' })
    const events = [logged(0, COMPOSING)]
    rerender({ events, resetKey: 'a' })
    act(() => result.current.submitLine('안녕'))

    rerender({ events: [...events], resetKey: 'a' })

    expect(result.current.hint).toBe('철수에게 편지를 쓰는 중 (1/40줄)')
  })

  it('40줄 뒤의 줄은 notice 한 번만 내고 송신하지 않는다', () => {
    const { result, rerender, send, notice } = setup({ events: [], resetKey: 'a' })
    rerender({ events: [logged(0, COMPOSING)], resetKey: 'a' })

    for (let i = 0; i < 40; i++) act(() => result.current.submitLine(`줄${i}`))
    act(() => result.current.submitLine('넘침'))

    expect(notice).toHaveBeenCalledTimes(1)
    expect(notice).toHaveBeenCalledWith('편지가 너무 깁니다. 줄 처음에 [.]을 치면 보냅니다.')
    expect(send).not.toHaveBeenCalled()
    expect(result.current.hint).toBe('철수에게 편지를 쓰는 중 (40/40줄)')
  })

  it('resetKey가 바뀌면 비활성이 되고 이후 `.`에도 송신하지 않는다', () => {
    const { result, rerender, send } = setup({ events: [], resetKey: 'a' })
    const events = [logged(0, COMPOSING)]
    rerender({ events, resetKey: 'a' })
    act(() => result.current.submitLine('안녕'))

    rerender({ events, resetKey: 'b' })
    expect(result.current.active).toBe(false)

    act(() => result.current.submitLine('.'))
    expect(send).not.toHaveBeenCalled()
  })

  it('resetKey 변화와 같은 렌더에 묶여 온, 끊기기 전 시작 이벤트는 composer를 열지 않는다', () => {
    const { result, rerender } = setup({ events: [], resetKey: 'a' })

    rerender({ events: [logged(0, COMPOSING)], resetKey: 'b' })

    expect(result.current.active).toBe(false)
  })

  it('resetKey 변화 뒤에 온 새 시작 이벤트는 다시 composer를 연다', () => {
    const { result, rerender } = setup({ events: [], resetKey: 'a' })
    rerender({ events: [logged(0, COMPOSING)], resetKey: 'a' })
    rerender({ events: [logged(0, COMPOSING)], resetKey: 'b' })

    rerender({ events: [logged(0, COMPOSING), logged(1, COMPOSING)], resetKey: 'b' })

    expect(result.current.active).toBe(true)
  })

  it('StrictMode 이중 effect에서도 마운트 로그를 재생하지 않고 새 시작은 한 번만 처리한다', () => {
    const { result, rerender, send } = setup(
      { events: [logged(0, COMPOSING)], resetKey: 'a' },
      StrictMode,
    )
    expect(result.current.active).toBe(false)

    rerender({ events: [logged(0, COMPOSING), logged(1, COMPOSING)], resetKey: 'a' })
    act(() => result.current.submitLine('안녕'))
    act(() => result.current.submitLine('.'))

    expect(send).toHaveBeenCalledTimes(1)
    expect(send).toHaveBeenCalledWith({ type: 'mail:send', recipient: '철수', lines: ['안녕'] })
  })
})
