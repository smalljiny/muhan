// WsClient.rejectLocally — 명령 입력란 로컬 해석 거부를 서버 거부와 같은 오류 배너 경로에 싣는다(#264 D4).
// 송신 없이 lastError를 rule_rejected로 두고, sticky 오류는 덮지 않으며, transient 수명으로 지워진다.
import { describe, it, expect, vi } from 'vitest'
import { makeHarness } from '../test/wsHarness.testutil.js'
import { makeRoom, roomEvent } from '../test/roomFixtures.testutil.js'

const MESSAGE = '무엇을 버리실려구요?'

function openHarness(): ReturnType<typeof makeHarness> {
  const h = makeHarness()
  h.client.connect()
  h.last().fireOpen()
  return h
}

describe('WsClient.rejectLocally', () => {
  it('stores the message as a rule_rejected lastError', () => {
    const h = openHarness()
    h.client.rejectLocally(MESSAGE)
    expect(h.client.getSnapshot().session.lastError).toEqual({
      code: 'rule_rejected',
      message: MESSAGE,
    })
  })

  it('notifies subscribers', () => {
    const h = openHarness()
    const listener = vi.fn()
    h.client.subscribe(listener)
    h.client.rejectLocally(MESSAGE)
    expect(listener).toHaveBeenCalled()
  })

  it('sends no frame', () => {
    const h = openHarness()
    h.client.rejectLocally(MESSAGE)
    expect(h.last().sent).toEqual([])
  })

  it.each(['unauthorized', 'forbidden'] as const)('does not overwrite a sticky %s error', (code) => {
    const h = openHarness()
    h.last().emit({ type: 'error', code, message: 'sticky' })
    h.client.rejectLocally(MESSAGE)
    expect(h.client.getSnapshot().session.lastError).toEqual({ code, message: 'sticky' })
  })

  it('is cleared by a transient-clearing event', () => {
    const h = openHarness()
    h.client.rejectLocally(MESSAGE)
    h.last().emit(roomEvent(makeRoom()))
    expect(h.client.getSnapshot().session.lastError).toBeNull()
  })

  it('is cleared by dismissError', () => {
    const h = openHarness()
    h.client.rejectLocally(MESSAGE)
    h.client.dismissError()
    expect(h.client.getSnapshot().session.lastError).toBeNull()
  })
})
