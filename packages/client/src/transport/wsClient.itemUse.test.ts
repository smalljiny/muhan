// WsClient 아이템 사용 버튼 송신 — 소지품 패널 종류별 버튼이 objectId만 실은 프레임을 보낸다(#205 G7·T12.2).
// 물약 `마셔` item:drink, 두루마리 `읽어` item:read, 막대 `사용` item:use. 프레임 형태는 removeItem과 같다.
import { describe, it, expect } from 'vitest'
import { connectedHarness, sentFrames } from '../test/wsHarness.testutil.js'

const SOCKET_CLOSED = 3

const CASES = [
  ['drinkItem', 'item:drink'],
  ['readItem', 'item:read'],
  ['useItem', 'item:use'],
] as const

describe('WsClient 아이템 사용 송신', () => {
  it.each(CASES)('%s는 objectId만 실은 %s를 보낸다', (method, type) => {
    const h = connectedHarness()
    expect(h.client[method]('obj-1')).toBe(true)
    expect(sentFrames(h.last())).toEqual([{ type, objectId: 'obj-1' }])
  })

  it.each(CASES)('%s는 미연결이면 false를 돌려주고 보내지 않는다', (method) => {
    const h = connectedHarness()
    h.last().readyState = SOCKET_CLOSED
    expect(h.client[method]('obj-1')).toBe(false)
    const errors = h.client.getSnapshot().errors
    expect(errors[errors.length - 1]?.kind).toBe('not-connected')
    expect(h.last().sent).toEqual([])
  })
})
