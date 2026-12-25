import { describe, expect, it, vi } from 'vitest'

import { connectedHarness, makeHarness } from '../test/wsHarness.testutil'

// 소켓이 열린 적 없이 닫힌 것을 알린다(google-login 스펙 §3.4). 브라우저는 업그레이드가 거부된 까닭을 알리지 않는다.

describe('WsClient subscribeUnopened', () => {
  it('열린 적 없이 닫히면 끊김으로 바꾼 뒤에 알린다', () => {
    const { client, last } = makeHarness()
    const statuses: string[] = []
    client.subscribeUnopened(() => statuses.push(client.getStatus()))
    client.connect()

    last().fireError()
    expect(statuses).toEqual([])
    last().close()

    expect(statuses).toEqual(['disconnected'])
  })

  it('열렸다가 끊기면 알리지 않는다', () => {
    const { client, last } = connectedHarness()
    const listener = vi.fn()
    client.subscribeUnopened(listener)

    last().close()

    expect(client.getStatus()).toBe('disconnected')
    expect(listener).not.toHaveBeenCalled()
  })

  it('앞의 소켓이 열렸어도 다시 연결한 소켓이 열리지 못하면 알린다', () => {
    const { client, last } = connectedHarness()
    const listener = vi.fn()
    client.subscribeUnopened(listener)
    last().close()

    client.reconnect()
    last().close()

    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('앞의 소켓이 열리지 못했어도 다시 연결한 소켓이 열렸다가 끊기면 알리지 않는다', () => {
    const { client, last } = makeHarness()
    client.connect()
    last().close()
    const listener = vi.fn()
    client.subscribeUnopened(listener)

    client.reconnect()
    last().fireOpen()
    last().close()

    expect(listener).not.toHaveBeenCalled()
  })

  it.each(['disconnect', 'reconnect'] as const)(
    '열리기 전에 %s로 스스로 닫은 소켓은 알리지 않는다',
    (method) => {
      const { client, created } = makeHarness()
      const listener = vi.fn()
      client.subscribeUnopened(listener)
      client.connect()
      const socket = created[0]!

      client[method]()
      // 브라우저는 스스로 닫은 소켓의 close를 나중에 알린다.
      socket.close()

      expect(socket.closed).toBe(true)
      expect(listener).not.toHaveBeenCalled()
    },
  )

  it('구독을 그만두면 알리지 않는다', () => {
    const { client, last } = makeHarness()
    const [kept, dropped] = [vi.fn(), vi.fn()]
    client.subscribeUnopened(kept)
    client.subscribeUnopened(dropped)()
    client.connect()

    last().close()

    expect(kept).toHaveBeenCalledTimes(1)
    expect(dropped).not.toHaveBeenCalled()
  })
})
