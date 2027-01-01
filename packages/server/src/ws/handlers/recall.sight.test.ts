import { afterEach, describe, expect, it, vi } from 'vitest'
import { RECALL_ROOM_ID } from '../../world/recall.js'
import { makeCreature, makeItem, roomFlags } from '../../world/roomFixtures.testutil.js'
import { RDARKR } from '../../world/roomFlags.js'
import { ME, NOW, setup } from './recall.testutil.js'

/**
 * 귀환 도착 `world:room`의 시야 게이트(`docs/specs/movement-rooms.md`) — 실명했거나 도착 방이 어두우면
 * 내용이 빈 가려진 뷰를 받는다.
 * 기존 귀환 케이스는 `recall.test.ts`가 맡는다.
 */

/** 가려질 내용이 있는 광장 — 점유자 C(`setup` 기본값)에 더해 설명·아이템·몬스터를 둔다. */
const PLAZA = {
  longDesc: '해가 드는 광장이다.',
  items: [makeItem(`${RECALL_ROOM_ID}:0`, '동전')],
  creatures: [makeCreature(`${RECALL_ROOM_ID}:m0`, '들쥐')],
}

const obscuredRoom = (obscured: 'blind' | 'dark') => ({
  type: 'world:room',
  roomId: RECALL_ROOM_ID,
  name: '',
  longDesc: '',
  exits: [],
  exitPlaces: [],
  occupants: [],
  items: [],
  creatures: [],
  trainingClass: null,
  services: [],
  obscured,
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('createRecallHandler — 도착 방 시야 게이트', () => {
  it('실명한 사람이 귀환하면 광장으로 옮겨지고 blind 가려진 world:room을 받는다', () => {
    const h = setup({
      character: { statusEffects: { blind: { until: NOW + 100 } } },
      plaza: PLAZA,
    })

    const events = h.run()

    expect(events[1]).toEqual(obscuredRoom('blind'))
    expect(h.source.occupants.has(ME)).toBe(false)
    expect(h.plaza.occupants.has(ME)).toBe(true)
    expect(h.registry.get(ME)?.character.currentRoom).toBe(RECALL_ROOM_ID)
  })

  it('빛이 없는 사람이 어두운 도착 방으로 귀환하면 dark 가려진 world:room을 받는다', () => {
    const h = setup({ plaza: { ...PLAZA, flags: roomFlags(RDARKR) } })

    const events = h.run()

    expect(events[1]).toEqual(obscuredRoom('dark'))
  })
})
