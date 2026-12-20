import { describe, it, expect, vi } from 'vitest'
import type { ServerEvent } from 'shared'
import { PBLIND } from '../world/hexFlags.js'
import { RDARKR } from '../world/roomFlags.js'
import {
  flagsHex,
  HIDDEN_FLAGS,
  makeCreature,
  makeRoom,
  makeRoomViewSources,
  NO_FLAGS,
  roomFlags,
} from '../world/roomFixtures.testutil.js'
import { projectRoomView } from '../world/roomView.js'
import { createRoomChangedNotifier } from './roomChangedNotifier.js'
import { createRoomBroadcast, type SendToRoom } from './roomBroadcast.js'

/**
 * roomChangedNotifier — 틱 처리(wander-out·scavenge·random 스폰)로 방 표시 내용이 바뀌면 그 방 점유자 전원에게
 * 새 `world:room` 뷰를 보낸다. 뷰는 수신자별 빌더로 투영해 관찰자마다 숨은 점유자를 뺀다(#247). 수신자별 뷰
 * 생성 실패는 방 송신기가 그 수신자만 건너뛰고, 통지기는 어떤 경우에도 던지지 않는다.
 */

type SentEvent = Parameters<SendToRoom>[1]

/** 송신기에 넘긴 수신자별 빌더를 `recipientId`로 푼다. */
function eventFor(event: SentEvent | undefined, recipientId: string): ServerEvent | undefined {
  return typeof event === 'function' ? event(recipientId) : event
}

function fixture(hiddenIds: readonly string[] = []) {
  const sendToRoom = vi.fn<SendToRoom>()
  const error = vi.fn()
  const names = new Map([
    ['p1', '갑돌'],
    ['p2', '을순'],
  ])
  const resolveCharacterName = vi.fn((id: string) => names.get(id))
  const hidden = new Set(hiddenIds)
  const resolveActorFlags = (id: string): string => (hidden.has(id) ? HIDDEN_FLAGS : '')
  const sources = makeRoomViewSources({ resolveCharacterName, resolveActorFlags })
  const notify = createRoomChangedNotifier({ sendToRoom, ...sources, logger: { error } })
  return { sendToRoom, error, resolveCharacterName, resolveActorFlags, sources, notify }
}

describe('createRoomChangedNotifier', () => {
  it('방의 현재 뷰를 refresh 표지를 단 world:room으로 그 방 점유자 전원에게(exclude 없이) 보낸다', () => {
    const { sendToRoom, error, sources, notify } = fixture()
    const room = makeRoom({
      roomId: 100,
      occupants: new Set(['p1']),
      creatures: [makeCreature('100:c0', '들쥐', { flags: NO_FLAGS })],
    })

    notify(room)

    expect(sendToRoom).toHaveBeenCalledTimes(1)
    const [target, event, exclude] = sendToRoom.mock.calls[0] ?? []
    expect(target).toBe(room)
    expect(exclude).toBeUndefined()
    const expected: ServerEvent = {
      type: 'world:room',
      ...projectRoomView(room, sources, 'p1'),
      refresh: true,
    }
    expect(eventFor(event, 'p1')).toEqual(expected)
    expect(error).not.toHaveBeenCalled()
  })

  it('수신자마다 그 관찰자 기준으로 숨은 점유자를 빼고 본인 뷰에는 본인을 남긴다', () => {
    const { sendToRoom, notify } = fixture(['p2'])
    const room = makeRoom({ roomId: 100, occupants: new Set(['p1', 'p2']) })

    notify(room)

    const event = sendToRoom.mock.calls[0]?.[1]
    const p1View = eventFor(event, 'p1')
    const p2View = eventFor(event, 'p2')
    if (p1View?.type !== 'world:room' || p2View?.type !== 'world:room') {
      throw new Error('world:room이 아니다')
    }
    expect(p1View.occupants).toEqual([{ characterId: 'p1', name: '갑돌' }])
    expect(p2View.occupants).toEqual([
      { characterId: 'p1', name: '갑돌' },
      { characterId: 'p2', name: '을순' },
    ])
  })

  it('한 수신자의 뷰 생성이 던지면 실 방 송신기가 그 수신자만 건너뛰고 나머지에게 보낸다', () => {
    const sent: Array<{ to: string; event: ServerEvent }> = []
    const error = vi.fn()
    const sendToRoom = createRoomBroadcast({
      sendToCharacter: (to, event) => sent.push({ to, event }),
      logger: { error },
    })
    const notify = createRoomChangedNotifier({
      sendToRoom,
      ...makeRoomViewSources(),
      resolveActorFlags: (id) => {
        if (id === 'p2') throw new Error('flags 합성 실패')
        return ''
      },
      logger: { error },
    })
    // 빛 없는 어두운 방 — p1은 가려진 뷰라 점유자 flags를 읽지 않고, p2만 본인 시야 판정에서 던진다.
    const room = makeRoom({
      roomId: 100,
      flags: roomFlags(RDARKR),
      occupants: new Set(['p1', 'p2']),
    })

    expect(() => notify(room)).not.toThrow()

    expect(sent.map((s) => s.to)).toEqual(['p1'])
    expect(error).toHaveBeenCalledTimes(1)
    expect(error.mock.calls[0]?.[0]).toMatchObject({
      characterId: 'p2',
      roomId: 100,
      eventType: 'per-recipient',
    })
  })

  it('실명 관찰자에게만 가려진 뷰를 보내고 다른 관찰자는 기존 뷰를 받는다', () => {
    const sendToRoom = vi.fn<SendToRoom>()
    const resolveActorFlags = (id: string): string => (id === 'p2' ? flagsHex(PBLIND) : '')
    const sources = makeRoomViewSources({
      resolveCharacterName: (id) => `이름:${id}`,
      resolveActorFlags,
    })
    const notify = createRoomChangedNotifier({ sendToRoom, ...sources, logger: { error: vi.fn() } })
    const room = makeRoom({
      roomId: 100,
      occupants: new Set(['p1', 'p2']),
      creatures: [makeCreature('100:c0', '들쥐', { flags: NO_FLAGS })],
    })

    notify(room)

    const event = sendToRoom.mock.calls[0]?.[1]
    expect(eventFor(event, 'p2')).toEqual({
      type: 'world:room',
      roomId: 100,
      name: '',
      longDesc: '',
      exits: [],
      occupants: [],
      items: [],
      creatures: [],
      obscured: 'blind',
      refresh: true,
    })
    const p1View = eventFor(event, 'p1')
    expect(p1View).toEqual({
      type: 'world:room',
      ...projectRoomView(room, sources, 'p1'),
      refresh: true,
    })
    expect(p1View).toMatchObject({ name: '작은 방', creatures: [{ name: '들쥐' }] })
    expect(p1View).not.toHaveProperty('obscured')
  })

  it('전송 1회 안에서 점유자 은신 판정·이름 해석을 점유자당 1회만 한다(관찰자 수에 비례하지 않음)', () => {
    const sent: Array<{ to: string; event: ServerEvent }> = []
    const sendToRoom = createRoomBroadcast({
      sendToCharacter: (to, event) => sent.push({ to, event }),
      logger: { error: vi.fn() },
    })
    const resolveActorFlags = vi.fn((id: string) => (id === 'p3' ? HIDDEN_FLAGS : ''))
    const resolveCharacterName = vi.fn((id: string) => `이름:${id}`)
    const notify = createRoomChangedNotifier({
      sendToRoom,
      ...makeRoomViewSources({ resolveCharacterName, resolveActorFlags }),
      logger: { error: vi.fn() },
    })
    const ids = ['p1', 'p2', 'p3', 'p4']
    const room = makeRoom({ roomId: 100, occupants: new Set(ids) })

    notify(room)

    expect(sent.map((s) => s.to)).toEqual(ids)
    expect(resolveActorFlags).toHaveBeenCalledTimes(ids.length)
    expect(resolveCharacterName).toHaveBeenCalledTimes(ids.length)
    expect(sent.find((s) => s.to === 'p3')?.event).toMatchObject({
      occupants: ids.map((id) => ({ characterId: id, name: `이름:${id}` })),
    })
    expect(sent.find((s) => s.to === 'p1')?.event).toMatchObject({
      occupants: ['p1', 'p2', 'p4'].map((id) => ({ characterId: id, name: `이름:${id}` })),
    })
  })

  it('송신기가 던져도 던지지 않고 로그를 남긴다', () => {
    const { sendToRoom, error, notify } = fixture()
    sendToRoom.mockImplementation(() => {
      throw new Error('송신 실패')
    })
    const room = makeRoom({ roomId: 100, occupants: new Set(['p1']) })

    expect(() => notify(room)).not.toThrow()
    expect(error).toHaveBeenCalledTimes(1)
  })

  it('로거 자체가 던져도 던지지 않는다', () => {
    const { sendToRoom, error, notify } = fixture()
    sendToRoom.mockImplementation(() => {
      throw new Error('송신 실패')
    })
    error.mockImplementation(() => {
      throw new Error('로거 실패')
    })

    expect(() => notify(makeRoom({ occupants: new Set(['p1']) }))).not.toThrow()
  })

  it('roomId 읽기마저 던져도 던지지 않는다', () => {
    const { sendToRoom, error, notify } = fixture()
    sendToRoom.mockImplementation(() => {
      throw new Error('송신 실패')
    })
    const room = Object.defineProperty({ ...makeRoom() }, 'roomId', {
      get(): number {
        throw new Error('roomId 읽기 실패')
      },
    })

    expect(() => notify(room)).not.toThrow()
    expect(error).toHaveBeenCalledTimes(1)
  })
})
