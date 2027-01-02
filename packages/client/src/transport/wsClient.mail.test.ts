// WsClient 편지 지우기 송신(mail-delete-button 스펙 §3.3). letterIds가 빠진 mail:delete는 편지를 모두 지우므로, 나간
// 프레임에 그 키가 있는지 본다.
import { MAILBOX_READ_LIMIT } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { connectedHarness, sentFrames } from '../test/wsHarness.testutil.js'

const SOCKET_CLOSED = 3

describe('WsClient deleteLetters', () => {
  it('고른 편지의 id를 실은 mail:delete 하나를 보낸다', () => {
    const h = connectedHarness()

    expect(h.client.deleteLetters(['l1', 'l2'])).toBe(true)

    expect(sentFrames(h.last())).toEqual([{ type: 'mail:delete', letterIds: ['l1', 'l2'] }])
  })

  it('한 번에 받을 수 있는 편지를 모두 싣는다', () => {
    const h = connectedHarness()
    const letterIds = Array.from({ length: MAILBOX_READ_LIMIT }, (_, index) => `l${index}`)

    expect(h.client.deleteLetters(letterIds)).toBe(true)

    expect(sentFrames(h.last())).toEqual([{ type: 'mail:delete', letterIds }])
  })

  it('빈 배열이면 false를 돌려주고 아무것도 보내지 않는다', () => {
    const h = connectedHarness()

    expect(h.client.deleteLetters([])).toBe(false)

    expect(h.last().sent).toEqual([])
  })

  it('미연결이면 false를 돌려주고 보내지 않는다', () => {
    const h = connectedHarness()
    h.last().readyState = SOCKET_CLOSED

    expect(h.client.deleteLetters(['l1'])).toBe(false)

    expect(h.client.getSnapshot().errors.at(-1)?.kind).toBe('not-connected')
    expect(h.last().sent).toEqual([])
  })
})
