import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RoomNode, ServerEvent } from 'shared'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { HIDDEN_FLAGS, makeRoom, makeRoomViewSources } from '../world/roomFixtures.testutil.js'
import { createPresenceBroadcaster } from './presenceBroadcaster.js'
import { createRoomBroadcast } from './roomBroadcast.js'
import { sendRevivalNotice, type RevivalNoticeDeps } from './revivalNotice.js'

/** 부활 이동 알림 헬퍼 — 실물 presence 방송기와 전송 spy 하나로 이벤트 순서를 단언한다. */

const FROM_ROOM = 50
const TO_ROOM = 60
const NAMES: Record<string, string> = {
  p1: '부활자',
  o1: '출발방손님',
  r1: '부활방손님',
  h1: '숨은손님',
}

function setup(rooms: readonly RoomNode[], hiddenIds: readonly string[] = []) {
  const sent: Array<{ to: string; event: ServerEvent }> = []
  const sendToCharacter = vi.fn((to: string, event: ServerEvent) => {
    sent.push({ to, event })
  })
  const logger = { warn: vi.fn(), error: vi.fn() }
  const logError = vi.fn()
  const resolveCharacterName = (id: string): string | undefined => NAMES[id]
  const roomsById = new Map(rooms.map((room) => [room.roomId, room]))
  const deps: RevivalNoticeDeps = {
    resolveRoomById: (roomId) => roomsById.get(roomId),
    ...makeRoomViewSources(),
    resolveCharacterName,
    resolveActorFlags: (id) => (hiddenIds.includes(id) ? HIDDEN_FLAGS : ''),
    presence: createPresenceBroadcaster({
      resolveCharacterName,
      resolveActorFlags: () => '',
      sendToRoom: createRoomBroadcast({ sendToCharacter, logger }),
      logger,
    }),
    sendToCharacter,
    logError,
  }
  const order = () => sent.map(({ to, event }) => `${event.type}>${to}`)
  return { deps, sent, logError, order }
}

describe('sendRevivalNotice', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  it('같은 방이면 본인에게 world:room만 보낸다', () => {
    const room = makeRoom({ roomId: FROM_ROOM, occupants: new Set(['p1', 'o1']) })
    const h = setup([room])
    sendRevivalNotice(h.deps, 'p1', makeCharacter({ _id: 'p1', currentRoom: FROM_ROOM }), room)
    expect(h.order()).toEqual(['world:room>p1'])
    expect(h.logError).not.toHaveBeenCalled()
  })

  it('다른 방이면 exited → entered presence 뒤 본인에게 부활 방 world:room을 보낸다', () => {
    const from = makeRoom({ roomId: FROM_ROOM, occupants: new Set(['o1']) })
    const to = makeRoom({ roomId: TO_ROOM, name: '부활의 방', occupants: new Set(['p1', 'r1']) })
    const h = setup([from, to])
    sendRevivalNotice(h.deps, 'p1', makeCharacter({ _id: 'p1', currentRoom: TO_ROOM }), from)
    expect(h.order()).toEqual(['world:presence>o1', 'world:presence>r1', 'world:room>p1'])
    expect(h.sent[0]?.event).toMatchObject({
      type: 'world:presence',
      roomId: FROM_ROOM,
      subject: { kind: 'player', characterId: 'p1' },
      change: { change: 'exited' },
    })
    expect(h.sent[1]?.event).toMatchObject({
      type: 'world:presence',
      roomId: TO_ROOM,
      subject: { kind: 'player', characterId: 'p1' },
      change: { change: 'entered' },
    })
    const room = h.sent[2]?.event
    expect(room).toMatchObject({ type: 'world:room', roomId: TO_ROOM })
    expect(h.logError).not.toHaveBeenCalled()
  })

  it('부활 방 world:room은 부활자 기준으로 숨은 다른 점유자를 빼고 숨은 본인은 남긴다(#247)', () => {
    const room = makeRoom({ roomId: FROM_ROOM, occupants: new Set(['p1', 'o1', 'h1']) })
    const h = setup([room], ['p1', 'h1'])
    sendRevivalNotice(h.deps, 'p1', makeCharacter({ _id: 'p1', currentRoom: FROM_ROOM }), room)
    const view = h.sent[0]?.event
    if (view?.type !== 'world:room') throw new Error('world:room이 아니다')
    expect(view.occupants.map((o) => o.characterId)).toEqual(['p1', 'o1'])
  })

  it('부활 방을 해석하지 못하면 아무것도 보내지 않고 로그만 남긴다', () => {
    const from = makeRoom({ roomId: FROM_ROOM, occupants: new Set(['o1']) })
    const h = setup([from])
    sendRevivalNotice(h.deps, 'p1', makeCharacter({ _id: 'p1', currentRoom: TO_ROOM }), from)
    expect(h.sent).toEqual([])
    expect(h.logError).toHaveBeenCalledWith(
      { characterId: 'p1', roomId: TO_ROOM },
      '부활 방을 찾을 수 없다',
    )
  })
})
