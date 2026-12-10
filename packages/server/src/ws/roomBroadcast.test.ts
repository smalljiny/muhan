import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RoomNode, ServerEvent } from 'shared'
import { makeRoom } from '../world/roomFixtures.testutil.js'
import { createRoomBroadcast, type RoomBroadcastDeps } from './roomBroadcast.js'

/**
 * 방 송신기 단위 테스트 — 전송 스파이와 가짜 logger로 스펙 §3.2 계약(스냅샷 순회·exclude·수신자별 격리·
 * 절대 던지지 않음)을 검증한다.
 */

const ROOM_ID = 7
const EVENT: ServerEvent = { type: 'system:reload', reason: '방 송신기 테스트' }

function roomWith(...ids: string[]): RoomNode {
  return makeRoom({ roomId: ROOM_ID, occupants: new Set(ids) })
}

function makeHarness(sendImpl?: (to: string, event: ServerEvent) => void) {
  const sent: Array<{ to: string; event: ServerEvent }> = []
  const sendToCharacter = vi.fn((to: string, event: ServerEvent) => {
    sendImpl?.(to, event)
    sent.push({ to, event })
  })
  const logger = { error: vi.fn() }
  const deps: RoomBroadcastDeps = { sendToCharacter, logger }
  return { sent, sendToCharacter, logger, sendToRoom: createRoomBroadcast(deps) }
}

/** 순회 자체가 던지는 점유 집합 — 최후 방어선 검증용. */
class ThrowingIterationSet extends Set<string> {
  constructor(private readonly boom: Error) {
    super(['x'])
  }
  override [Symbol.iterator](): never {
    throw this.boom
  }
}

describe('createRoomBroadcast', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  it('호출 시점 점유자 순서대로 전원에게 같은 이벤트 객체를 보낸다', () => {
    const h = makeHarness()
    h.sendToRoom(roomWith('a', 'b', 'c'), EVENT)
    expect(h.sent.map((s) => s.to)).toEqual(['a', 'b', 'c'])
    for (const s of h.sent) expect(s.event).toBe(EVENT)
  })

  it('exclude에 든 id를 건너뛰고, exclude를 생략하면 전원에게 보낸다', () => {
    const h = makeHarness()
    const room = roomWith('a', 'b', 'c')
    h.sendToRoom(room, EVENT, new Set(['b']))
    expect(h.sent.map((s) => s.to)).toEqual(['a', 'c'])
    h.sent.length = 0
    h.sendToRoom(room, EVENT)
    expect(h.sent.map((s) => s.to)).toEqual(['a', 'b', 'c'])
  })

  it('전송 중 점유 집합이 바뀌어도 대상은 호출 시점 스냅샷이다', () => {
    const room = roomWith('a', 'b', 'c')
    const h = makeHarness((to) => {
      if (to === 'a') {
        room.occupants.delete('b')
        room.occupants.add('z')
      }
    })
    h.sendToRoom(room, EVENT)
    expect(h.sent.map((s) => s.to)).toEqual(['a', 'b', 'c'])
  })

  it('한 수신자 전송이 던지면 그 수신자만 건너뛰고 나머지에게 보내며 1건 로깅한다', () => {
    const boom = new Error('boom')
    const h = makeHarness((to) => {
      if (to === 'b') throw boom
    })
    expect(() => h.sendToRoom(roomWith('a', 'b', 'c'), EVENT)).not.toThrow()
    expect(h.sent.map((s) => s.to)).toEqual(['a', 'c'])
    expect(h.logger.error).toHaveBeenCalledTimes(1)
    expect(h.logger.error).toHaveBeenCalledWith(
      { err: boom, characterId: 'b', roomId: ROOM_ID, eventType: EVENT.type },
      expect.any(String),
    )
  })

  it('logger.error마저 던져도 던지지 않는다', () => {
    const h = makeHarness(() => {
      throw new Error('send down')
    })
    h.logger.error.mockImplementation(() => {
      throw new Error('logger down')
    })
    expect(() => h.sendToRoom(roomWith('a', 'b'), EVENT)).not.toThrow()
    expect(h.sendToCharacter).toHaveBeenCalledTimes(2)
  })

  it('점유자 순회 자체가 던져도 던지지 않고 로깅한다', () => {
    const boom = new Error('iterate down')
    const h = makeHarness()
    const room = makeRoom({ roomId: ROOM_ID, occupants: new ThrowingIterationSet(boom) })
    expect(() => h.sendToRoom(room, EVENT)).not.toThrow()
    expect(h.sendToCharacter).not.toHaveBeenCalled()
    expect(h.logger.error).toHaveBeenCalledTimes(1)
    expect(h.logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ err: boom, roomId: ROOM_ID }),
      expect.any(String),
    )
  })

  it('이벤트 빌더를 넘기면 수신자마다 그 수신자 id로 빌드한 이벤트를 보낸다', () => {
    const h = makeHarness()
    const build = vi.fn((recipientId: string): ServerEvent => ({
      type: 'system:reload',
      reason: `to:${recipientId}`,
    }))
    h.sendToRoom(roomWith('a', 'b', 'c'), build)
    expect(build.mock.calls.map(([id]) => id)).toEqual(['a', 'b', 'c'])
    expect(h.sent).toEqual([
      { to: 'a', event: { type: 'system:reload', reason: 'to:a' } },
      { to: 'b', event: { type: 'system:reload', reason: 'to:b' } },
      { to: 'c', event: { type: 'system:reload', reason: 'to:c' } },
    ])
  })

  it('이벤트 빌더도 exclude를 적용해 제외된 수신자로는 빌드하지 않는다', () => {
    const h = makeHarness()
    const build = vi.fn((recipientId: string): ServerEvent => ({
      type: 'system:reload',
      reason: `to:${recipientId}`,
    }))
    h.sendToRoom(roomWith('a', 'b', 'c'), build, new Set(['b']))
    expect(build.mock.calls.map(([id]) => id)).toEqual(['a', 'c'])
    expect(h.sent.map((s) => s.to)).toEqual(['a', 'c'])
  })

  it('한 수신자의 빌더가 던지면 그 수신자만 건너뛰고 나머지에게 보내며 per-recipient로 로깅한다', () => {
    const boom = new Error('build down')
    const h = makeHarness()
    const build = (recipientId: string): ServerEvent => {
      if (recipientId === 'b') throw boom
      return { type: 'system:reload', reason: `to:${recipientId}` }
    }
    expect(() => h.sendToRoom(roomWith('a', 'b', 'c'), build)).not.toThrow()
    expect(h.sent.map((s) => s.to)).toEqual(['a', 'c'])
    expect(h.logger.error).toHaveBeenCalledTimes(1)
    expect(h.logger.error).toHaveBeenCalledWith(
      { err: boom, characterId: 'b', roomId: ROOM_ID, eventType: 'per-recipient' },
      expect.any(String),
    )
  })

  it('빌더가 undefined를 돌려준 수신자만 로그 없이 건너뛰고 나머지에게 보낸다', () => {
    const h = makeHarness()
    const build = vi.fn((recipientId: string): ServerEvent | undefined =>
      recipientId === 'b' ? undefined : { type: 'system:reload', reason: `to:${recipientId}` },
    )
    h.sendToRoom(roomWith('a', 'b', 'c'), build)
    expect(build.mock.calls.map(([id]) => id)).toEqual(['a', 'b', 'c'])
    expect(h.sent.map((s) => s.to)).toEqual(['a', 'c'])
    expect(h.sendToCharacter).not.toHaveBeenCalledWith('b', expect.anything())
    expect(h.logger.error).not.toHaveBeenCalled()
  })

  it('빌드한 이벤트의 전송이 던지면 빌드된 이벤트의 type으로 로깅한다', () => {
    const boom = new Error('send down')
    const h = makeHarness((to) => {
      if (to === 'a') throw boom
    })
    h.sendToRoom(roomWith('a'), () => EVENT)
    expect(h.logger.error).toHaveBeenCalledWith(
      { err: boom, characterId: 'a', roomId: ROOM_ID, eventType: EVENT.type },
      expect.any(String),
    )
  })

  it('정상 경로에서는 로깅하지 않는다', () => {
    const h = makeHarness()
    h.sendToRoom(roomWith('a', 'b'), EVENT, new Set(['a']))
    expect(h.logger.error).not.toHaveBeenCalled()
  })
})
