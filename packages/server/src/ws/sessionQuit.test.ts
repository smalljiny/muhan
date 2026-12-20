import { describe, expect, it, vi } from 'vitest'
import type { ServerEvent } from 'shared'
import type { ConnectionContext } from './connection.js'
import type { SessionBinding } from './sessionRegistry.js'
import { endSessionOnFarewell } from './sessionQuit.js'

/**
 * 끝 종결 신호 — dispatch 결과에 `session:farewell`이 있으면 바인딩을 `quit` 사유로 종결한다(D2).
 */

const binding: SessionBinding = {
  characterId: 'char-1',
  accountId: 'acct-1',
  connection: {} as ConnectionContext,
  link: 'live',
  graceTimer: null,
}

describe('endSessionOnFarewell', () => {
  it('session:farewell이 있으면 terminate(binding, quit)를 1회 부르고 true다', () => {
    const terminate = vi.fn()
    const events: ServerEvent[] = [{ type: 'session:farewell' }]

    expect(endSessionOnFarewell(events, binding, terminate)).toBe(true)
    expect(terminate).toHaveBeenCalledTimes(1)
    expect(terminate).toHaveBeenCalledWith(binding, 'quit')
  })

  it('다른 이벤트 사이에 있어도 1회만 부른다', () => {
    const terminate = vi.fn()
    const events: ServerEvent[] = [
      { type: 'error', code: 'internal', message: 'x' },
      { type: 'session:farewell' },
    ]

    expect(endSessionOnFarewell(events, binding, terminate)).toBe(true)
    expect(terminate).toHaveBeenCalledTimes(1)
  })

  it('없으면 부르지 않고 false다', () => {
    const terminate = vi.fn()
    const events: ServerEvent[] = [
      { type: 'error', code: 'rule_rejected', message: '10초동안 기다리세요.' },
    ]

    expect(endSessionOnFarewell(events, binding, terminate)).toBe(false)
    expect(endSessionOnFarewell([], binding, terminate)).toBe(false)
    expect(terminate).not.toHaveBeenCalled()
  })
})
