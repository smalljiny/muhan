import { describe, it, expect, vi } from 'vitest'
import { PBLIND } from '../../world/hexFlags.js'
import { noopApplyFall, noopReleaseStealth, type TryMoveDeps } from '../../world/tryMove.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import {
  flagsHex,
  makeCreature,
  makeExitTo,
  makeItem,
  makeRoom,
  makeRoomViewSources,
} from '../../world/roomFixtures.testutil.js'
import type { ActorContext } from '../actorContext.js'
import { createMoveHandler, type MoveFallDeps } from './move.js'

/**
 * 이동 도착 `world:room`의 시야 게이트(스펙 §3.3·§3.8 생산자 대표 경로) — 실명 이동자는 도착 방이 밝아도
 * 내용이 빈 가려진 뷰(`obscured: 'blind'`)를 받는다. 기존 이동 케이스는 `move.test.ts`가 맡는다.
 */

const actor: ActorContext = { accountId: 'acc-1', characterId: 'me' }

function makeFallDeps(): MoveFallDeps {
  return {
    liveRegistry: { get: vi.fn(), register: vi.fn() },
    combatRegistry: { get: vi.fn() },
    firePlayerDeath: vi.fn(),
    resolveRoomById: vi.fn(),
    sendToCharacter: vi.fn(),
    sendToRoom: vi.fn(),
    revival: {
      ...makeRoomViewSources(),
      presence: { broadcastLeave: vi.fn(), broadcastJoin: vi.fn() },
    },
    logger: { error: vi.fn() },
  }
}

describe('createMoveHandler — 도착 방 시야 게이트', () => {
  it('실명 이동자는 밝은 도착 방에서도 내용이 빈 blind 가려진 world:room을 받는다', () => {
    const source = makeRoom({
      roomId: 100,
      exits: [makeExitTo('동', 200)],
      occupants: new Set(['me']),
    })
    const dest = makeRoom({
      roomId: 200,
      name: '밝은 광장',
      longDesc: '해가 드는 광장이다.',
      exits: [makeExitTo('서', 100)],
      items: [makeItem('200:0', '동전')],
      creatures: [makeCreature('200:m0', '들쥐')],
      occupants: new Set(['char-2']),
    })
    const graph = new Map([
      [100, source],
      [200, dest],
    ])
    const tryMoveDeps: TryMoveDeps = {
      resolveRoom: (roomId) => graph.get(roomId),
      currentHour: () => 12,
      broadcastLeave: vi.fn(),
      broadcastJoin: vi.fn(),
      onRoomEntered: vi.fn(),
      onRoomLeft: vi.fn(),
      stealthRng: vi.fn(() => 1),
      releaseStealth: noopReleaseStealth,
      climbRng: () => 100,
      applyFall: noopApplyFall,
    }
    const resolveCharacterName = vi.fn((id: string) => `이름:${id}`)
    const handler = createMoveHandler({
      liveRegistry: {
        get: vi.fn(() => ({
          character: makeCharacter({ _id: 'me', currentRoom: 100 }),
          inventory: [],
        })),
        register: vi.fn(),
      },
      tryMoveDeps,
      markCharacterDirty: vi.fn(),
      ...makeRoomViewSources({
        resolveCharacterName,
        resolveActorFlags: (id) => (id === 'me' ? flagsHex(PBLIND) : ''),
      }),
      now: () => 0,
      fall: makeFallDeps(),
    })

    const event = handler({ type: 'world:move', direction: '동' }, actor)

    expect(dest.occupants.has('me')).toBe(true)
    expect(event).toEqual({
      type: 'world:room',
      roomId: 200,
      name: '',
      longDesc: '',
      exits: [],
      exitPlaces: [],
      occupants: [],
      items: [],
      creatures: [],
      trainingClass: null,
      services: [],
      obscured: 'blind',
    })
    expect(resolveCharacterName).not.toHaveBeenCalled()
  })
})
