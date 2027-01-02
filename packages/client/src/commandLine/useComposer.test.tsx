import { act, renderHook } from '@testing-library/react'
import { StrictMode, type ReactNode } from 'react'
import type { ClientCommand, ServerEvent } from 'shared/protocol'
import { describe, expect, it, vi } from 'vitest'

import type { LoggedEvent } from '../transport/wsClient'
import { useComposer, type ComposerHookOptions } from './useComposer'

// composer 훅(post-office-mail 계획 Story 9 T9.1, OQ4·OQ6, web-client-compose-box 스펙 §3.1) — 이벤트 로그의 새 seq
// 시작 이벤트로 composer를 열고, resetKey 변화로 초기화하며, 초안과 입력란 줄의 effect를 send·log·notice로 실행한다.

const COMPOSING: ServerEvent = { type: 'mail:composing', recipient: '철수' }
const BOARD: ServerEvent = { type: 'board:composing' }
const NOT_START: ServerEvent = { type: 'mail:sent' }
const HELLO = { kind: 'mail', lines: ['안녕'] } as const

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
  const log = vi.fn<(message: string) => void>()
  const hook = renderHook(
    (props: Props) => {
      const options: ComposerHookOptions = { ...props, send, notice, log }
      return useComposer(options)
    },
    { initialProps: initial, wrapper },
  )
  return { ...hook, send, notice, log }
}

describe('useComposer', () => {
  it('마운트 때 이미 로그에 있던 mail:composing은 재생하지 않는다', () => {
    const { result } = setup({ events: [logged(0, COMPOSING)], resetKey: 'a' })

    expect(result.current.active).toBe(false)
    expect(result.current.prompt).toBe('')
    expect(result.current.hint).toBe('')
    expect(result.current.draft).toBeNull()
  })

  it('새 seq의 mail:composing이면 활성이 되고 받는 사람이 있는 초안을 낸다', () => {
    const { result, rerender } = setup({ events: [logged(0, NOT_START)], resetKey: 'a' })

    rerender({ events: [logged(0, NOT_START), logged(1, COMPOSING)], resetKey: 'a' })

    expect(result.current.active).toBe(true)
    expect(result.current.draft).toMatchObject({ kind: 'mail', recipient: '철수' })
    expect(result.current.prompt).toBe('')
    expect(result.current.hint).toBe('')
  })

  it('초안을 보내면 mail:send 하나를 보내고 비활성이 되며, 이어서 또 보내거나 그만둬도 아무 일이 없다', () => {
    const { result, rerender, send, notice, log } = setup({ events: [], resetKey: 'a' })
    rerender({ events: [logged(0, COMPOSING)], resetKey: 'a' })

    act(() => {
      result.current.sendDraft(HELLO)
      result.current.sendDraft(HELLO)
      result.current.cancelDraft()
    })

    expect(send.mock.calls).toEqual([[{ type: 'mail:send', recipient: '철수', lines: ['안녕'] }]])
    expect(notice).not.toHaveBeenCalled()
    expect(log).not.toHaveBeenCalled()
    expect(result.current.active).toBe(false)
    expect(result.current.draft).toBeNull()
  })

  it('그만두면 보내지 않고 로그에 한 번만 남긴다', () => {
    const { result, rerender, send, notice, log } = setup({ events: [], resetKey: 'a' })
    rerender({ events: [logged(0, BOARD)], resetKey: 'a' })

    act(() => {
      result.current.cancelDraft()
      result.current.cancelDraft()
      result.current.sendDraft({ kind: 'board', title: '공지', lines: ['안녕'] })
    })

    expect(log.mock.calls).toEqual([['게시물 작성을 취소합니다.']])
    expect(send).not.toHaveBeenCalled()
    expect(notice).not.toHaveBeenCalled()
    expect(result.current.active).toBe(false)
  })

  it('보낼 수 없는 초안은 보내지 않고 열어 둔다', () => {
    const { result, rerender, send } = setup({ events: [], resetKey: 'a' })
    rerender({ events: [logged(0, COMPOSING)], resetKey: 'a' })

    act(() => result.current.sendDraft({ kind: 'mail', lines: [] }))

    expect(send).not.toHaveBeenCalled()
    expect(result.current.active).toBe(true)
  })

  it('초안이 열린 동안 입력란 줄은 아무 일도 하지 않는다', () => {
    const { result, rerender, send, notice, log } = setup({ events: [], resetKey: 'a' })
    rerender({ events: [logged(0, COMPOSING)], resetKey: 'a' })

    act(() => result.current.submitLine('.'))

    for (const effect of [send, notice, log]) expect(effect).not.toHaveBeenCalled()
    expect(result.current.active).toBe(true)
  })

  it('초안의 key는 같은 로그로 다시 렌더하면 그대로고, 새 쓰기 허락마다 바뀐다', () => {
    const { result, rerender } = setup({ events: [], resetKey: 'a' })
    const events = [logged(3, COMPOSING)]
    rerender({ events, resetKey: 'a' })
    const first = result.current.draft?.key
    expect(first).toBeDefined()

    rerender({ events: [...events], resetKey: 'a' })
    rerender({ events: [...events, logged(4, NOT_START)], resetKey: 'a' })
    expect(result.current.draft?.key).toBe(first)

    rerender({ events: [...events, logged(4, NOT_START), logged(5, COMPOSING)], resetKey: 'a' })
    expect(result.current.draft).toMatchObject({ kind: 'mail', recipient: '철수' })
    expect(result.current.draft?.key).not.toBe(first)
  })

  it('게시글을 쓰는 중에 또 온 쓰기 허락은 key를 바꾸지 않고, 그만둔 뒤에 온 것은 새로 연다', () => {
    const { result, rerender } = setup({ events: [], resetKey: 'a' })
    rerender({ events: [logged(0, BOARD)], resetKey: 'a' })
    const first = result.current.draft
    expect(first).toMatchObject({ kind: 'board' })

    rerender({ events: [logged(0, BOARD), logged(1, BOARD)], resetKey: 'a' })
    expect(result.current.draft).toEqual(first)

    act(() => result.current.cancelDraft())
    expect(result.current.draft).toBeNull()

    rerender({ events: [logged(0, BOARD), logged(1, BOARD), logged(2, BOARD)], resetKey: 'a' })
    expect(result.current.draft).toMatchObject({ kind: 'board' })
    expect(result.current.draft?.key).not.toBe(first?.key)
  })

  it('한 번에 온 이벤트에서는 마지막 쓰기 허락이 남는다', () => {
    const { result, rerender } = setup({ events: [], resetKey: 'a' })

    rerender({
      events: [logged(0, COMPOSING), logged(1, NOT_START), logged(2, BOARD), logged(3, NOT_START)],
      resetKey: 'a',
    })

    expect(result.current.draft).toMatchObject({ kind: 'board' })
  })

  it('한 줄씩 받는 갈래는 초안 없이 자리표시와 힌트를 낸다', () => {
    const { result, rerender } = setup({ events: [], resetKey: 'a' })
    rerender({
      events: [logged(0, { type: 'forge:composing', variant: 'forge', classBarred: false })],
      resetKey: 'a',
    })

    expect(result.current.active).toBe(true)
    expect(result.current.draft).toBeNull()
    expect(result.current.prompt).toBe(': ')
  })

  it('resetKey가 바뀌면 비활성이 되고 이후 초안을 보내도 송신하지 않는다', () => {
    const { result, rerender, send } = setup({ events: [], resetKey: 'a' })
    const events = [logged(0, COMPOSING)]
    rerender({ events, resetKey: 'a' })

    rerender({ events, resetKey: 'b' })
    expect(result.current.active).toBe(false)
    expect(result.current.draft).toBeNull()

    act(() => result.current.sendDraft(HELLO))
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
    act(() => result.current.sendDraft(HELLO))

    expect(send).toHaveBeenCalledTimes(1)
    expect(send).toHaveBeenCalledWith({ type: 'mail:send', recipient: '철수', lines: ['안녕'] })
  })

  it('이미 본 이벤트는 다시 읽지 않는다(#356)', () => {
    let reads = 0
    const seen = Array.from({ length: 200 }, (_, seq) => ({
      get seq() {
        reads += 1
        return seq
      },
      get event(): ServerEvent {
        throw new Error(`이미 본 이벤트를 읽었다: ${seq}`)
      },
    }))
    const { result, rerender } = setup({ events: seen, resetKey: 'a' })

    reads = 0
    rerender({ events: [...seen, logged(200, COMPOSING)], resetKey: 'a' })

    expect(result.current.draft).toMatchObject({ kind: 'mail' })
    // 커서와 만나는 마지막 것의 번호만 본다.
    expect(reads).toBeLessThanOrEqual(1)

    reads = 0
    rerender({ events: [...seen, logged(200, COMPOSING)], resetKey: 'b' })
    expect(reads).toBe(0)
  })
})
