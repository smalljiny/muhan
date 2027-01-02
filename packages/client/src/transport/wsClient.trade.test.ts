// WsClient 가치·팔아·수리 송신(pawn-repair-buttons 스펙 §3.3) — 소지품을 objectId로만 지목한다.
import { describe, expect, it } from 'vitest'

import { connectedHarness, sentFrames } from '../test/wsHarness.testutil.js'

const SOCKET_CLOSED = 3
const ACTIONS = ['value', 'sell', 'repair'] as const

describe('WsClient tradeItem', () => {
  it.each(ACTIONS)('%s는 action과 objectId만 실은 item:shop을 보낸다', (action) => {
    const h = connectedHarness()
    expect(h.client.tradeItem(action, 'obj-1')).toBe(true)
    expect(sentFrames(h.last())).toEqual([{ type: 'item:shop', action, objectId: 'obj-1' }])
  })

  it.each(ACTIONS)('%s는 미연결이면 false를 돌려주고 보내지 않는다', (action) => {
    const h = connectedHarness()
    h.last().readyState = SOCKET_CLOSED
    expect(h.client.tradeItem(action, 'obj-1')).toBe(false)
    expect(h.client.getSnapshot().errors.at(-1)?.kind).toBe('not-connected')
    expect(h.last().sent).toEqual([])
  })
})
