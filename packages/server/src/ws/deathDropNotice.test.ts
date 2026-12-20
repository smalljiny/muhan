import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ServerEvent } from 'shared'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import {
  HIDDEN_FLAGS,
  makeItem,
  makeRoom,
  makeRoomViewSources,
} from '../world/roomFixtures.testutil.js'
import { createRoomBroadcast } from './roomBroadcast.js'
import {
  sendDeathInventory,
  sendDeathRoomView,
  type DeathDropNoticeDeps,
} from './deathDropNotice.js'

/** 사망 장비 알림 헬퍼 — 실물 방 송신기와 전송 spy 하나로 수신자·페이로드를 단언한다. */

const DEATH_ROOM = 70
const NAMES: Record<string, string> = { p1: '사망자', o1: '구경꾼', o2: '동료', h1: '숨은손님' }

function setup(hiddenIds: readonly string[] = []) {
  const sent: Array<{ to: string; event: ServerEvent }> = []
  const sendToCharacter = vi.fn((to: string, event: ServerEvent) => {
    sent.push({ to, event })
  })
  const logger = { warn: vi.fn(), error: vi.fn() }
  const deps: DeathDropNoticeDeps = {
    sendToCharacter,
    sendToRoom: createRoomBroadcast({ sendToCharacter, logger }),
    ...makeRoomViewSources(),
    resolveCharacterName: (id) => NAMES[id],
    resolveActorFlags: (id) => (hiddenIds.includes(id) ? HIDDEN_FLAGS : ''),
  }
  return { deps, sent, logger }
}

describe('sendDeathInventory', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  it("본인에게 최신 소지품으로 inventory:snapshot{reason:'death'}를 보낸다", () => {
    const h = setup()
    const armor = makeObjectInstance({ _id: 'o-armor', name: '갑옷', equipped: false, slot: 0 })
    const potion = makeObjectInstance({ _id: 'o-pot', name: '빵', equipped: false, slot: null })
    sendDeathInventory(h.deps, 'p1', {
      character: makeCharacter({ _id: 'p1' }),
      inventory: [armor, potion],
    })
    expect(h.sent).toHaveLength(1)
    expect(h.sent[0]?.to).toBe('p1')
    expect(h.sent[0]?.event).toEqual({
      type: 'inventory:snapshot',
      reason: 'death',
      items: [
        { id: 'o-armor', name: '갑옷', equipped: false, slot: 0 },
        { id: 'o-pot', name: '빵', equipped: false, slot: null },
      ],
    })
  })

  it('소지품이 비어 있어도 빈 items로 보낸다', () => {
    const h = setup()
    sendDeathInventory(h.deps, 'p1', { character: makeCharacter({ _id: 'p1' }), inventory: [] })
    expect(h.sent.map(({ event }) => event)).toEqual([
      { type: 'inventory:snapshot', reason: 'death', items: [] },
    ])
  })

  it('전송이 던지면 호출자에게 그대로 올린다(격리는 호출자 몫)', () => {
    const h = setup()
    const boom = new Error('전송 실패')
    const deps: DeathDropNoticeDeps = {
      ...h.deps,
      sendToCharacter: () => {
        throw boom
      },
    }
    expect(() =>
      sendDeathInventory(deps, 'p1', { character: makeCharacter({ _id: 'p1' }), inventory: [] }),
    ).toThrow(boom)
  })
})

describe('sendDeathRoomView', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  it('사망한 방 점유자에게 관찰자별 world:room을 보내고 사망자는 뺀다', () => {
    const h = setup(['h1'])
    const dropped = makeItem('floor-1', '장검')
    const room = makeRoom({
      roomId: DEATH_ROOM,
      occupants: new Set(['p1', 'o1', 'h1']),
      items: [dropped],
    })
    sendDeathRoomView(h.deps, room, 'p1')
    expect(h.sent.map(({ to, event }) => `${event.type}>${to}`)).toEqual([
      'world:room>o1',
      'world:room>h1',
    ])
    const toO1 = h.sent[0]?.event
    if (toO1?.type !== 'world:room') throw new Error('world:room이 아니다')
    expect(toO1.roomId).toBe(DEATH_ROOM)
    expect(toO1.items.map((item) => item.name)).toEqual(['장검'])
    // 관찰자별 투영 — o1에게 숨은 h1은 빠지고, h1 본인 뷰에는 h1이 남는다(#247).
    expect(toO1.occupants.map((o) => o.characterId)).toEqual(['o1', 'p1'])
    const toH1 = h.sent[1]?.event
    if (toH1?.type !== 'world:room') throw new Error('world:room이 아니다')
    expect(toH1.occupants.map((o) => o.characterId)).toEqual(['o1', 'p1', 'h1'])
  })

  it('사망자가 이미 방을 떠났으면 남은 점유자 전원이 받는다', () => {
    const h = setup()
    const room = makeRoom({ roomId: DEATH_ROOM, occupants: new Set(['o1', 'o2']) })
    sendDeathRoomView(h.deps, room, 'p1')
    expect(h.sent.map(({ to }) => to)).toEqual(['o1', 'o2'])
  })

  it('남은 점유자가 없으면 아무것도 보내지 않는다', () => {
    const h = setup()
    const room = makeRoom({ roomId: DEATH_ROOM, occupants: new Set(['p1']) })
    sendDeathRoomView(h.deps, room, 'p1')
    expect(h.sent).toEqual([])
  })
})
