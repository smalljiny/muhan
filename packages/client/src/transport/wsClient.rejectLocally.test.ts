// WsClient.rejectLocally — 명령 입력란 로컬 해석 거부를 서버 거부와 같은 lastError에 싣고(#264 D4) 로그에도 남긴다.
// 송신 없이 lastError를 rule_rejected로 두고, sticky 오류는 덮지 않으며, transient 수명으로 지워진다. 로그의 줄은
// lastError와 상관없이 부를 때마다 하나씩 남는다.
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

  it('거절 표시를 단 알림 줄 하나를 로그에 남긴다', () => {
    const h = openHarness()
    h.client.logCommand('버려')
    h.client.rejectLocally(MESSAGE)
    expect(h.client.getSnapshot().commands).toEqual([
      { seq: 0, text: '버려' },
      { seq: 1, text: MESSAGE, notice: true, rejection: true },
    ])
  })

  it('같은 거절도 되풀이할 때마다 한 줄씩 남긴다', () => {
    const h = openHarness()
    h.client.rejectLocally(MESSAGE)
    h.client.rejectLocally(MESSAGE)
    expect(h.client.getSnapshot().commands.map(({ seq }) => seq)).toEqual([0, 1])
  })

  it.each(['unauthorized', 'forbidden'] as const)(
    'sticky %s 오류는 덮지 않고 로그의 줄은 남긴다',
    (code) => {
      const h = openHarness()
      h.last().emit({ type: 'error', code, message: 'sticky' })
      h.client.rejectLocally(MESSAGE)
      const { session, commands } = h.client.getSnapshot()
      expect(session.lastError).toEqual({ code, message: 'sticky' })
      expect(commands).toEqual([{ seq: 1, text: MESSAGE, notice: true, rejection: true }])
    },
  )

  it('logNotice의 알림에는 거절 표시를 달지 않는다', () => {
    const h = openHarness()
    h.client.logNotice('편지 쓰기를 그만두었습니다.')
    expect(h.client.getSnapshot().commands).toEqual([
      { seq: 0, text: '편지 쓰기를 그만두었습니다.', notice: true },
    ])
  })

  it('is cleared by a transient-clearing event', () => {
    const h = openHarness()
    h.client.rejectLocally(MESSAGE)
    h.last().emit(roomEvent(makeRoom()))
    expect(h.client.getSnapshot().session.lastError).toBeNull()
  })

  it('is cleared by dismissError but keeps its log line', () => {
    const h = openHarness()
    h.client.rejectLocally(MESSAGE)
    h.client.dismissError()
    expect(h.client.getSnapshot().session.lastError).toBeNull()
    expect(h.client.getSnapshot().commands).toHaveLength(1)
  })
})
