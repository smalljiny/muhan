import { describe, expect, it, vi } from 'vitest'
import type { Character } from 'shared'
import { assemblePlayerCombatState } from '../../combat/assemblePlayerCombatState.js'
import { createCombatRegistry } from '../../combat/combatRegistry.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { createLiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import { XCLIMB } from '../../world/moveGates.js'
import {
  exitFlags,
  makeExitTo,
  makeRoom,
  NO_FLAGS,
  makeRoomViewSources,
} from '../../world/roomFixtures.testutil.js'
import { createScriptedMrand } from '../../world/scriptedMrand.testutil.js'
import {
  noopOnRoomEntered,
  noopOnRoomLeft,
  noopReleaseStealth,
  type TryMoveDeps,
} from '../../world/tryMove.js'
import { createApplyFall } from '../climbFall.js'
import { createRoomBroadcast } from '../roomBroadcast.js'
import { createMoveHandler, type MoveFallDeps } from './move.js'

/**
 * 이동 핸들러 등반 낙상 — 낙상 저항 `bonus[dex]*5`의 민첩이 유효 민첩(`effectiveStatsAt`)이다
 * (class-self-buff-skills §3.4 now 행). 활성 기술이 없을 때의 값은 `move.test.ts`·`move.climb.test.ts`가 고정한다.
 *
 * base 민첩 10(bonus 0) → 저항 0, fall 50. 활보법 유효 민첩 25(bonus 4) → 저항 20, fall 30. 굴림 30은 base에서는
 * 낙상, 활보법에서는 낙상이 아니다. 활보법에서 굴림 29는 여전히 낙상이다(저항이 정확히 20).
 */

const ME = 'me'
const SOURCE = 100
const TARGET = 200
const NOW = 500
const HP = 40
const DAMAGE = 7

function setup(character: Partial<Character>, climbRolls: readonly number[]) {
  const source = makeRoom({
    roomId: SOURCE,
    exits: [makeExitTo('위', TARGET, exitFlags(XCLIMB))],
    occupants: new Set([ME]),
  })
  const dest = makeRoom({ roomId: TARGET, name: '절벽 위', exits: [] })
  const rooms = new Map([
    [SOURCE, source],
    [TARGET, dest],
  ])
  const resolveRoom = (roomId: number) => rooms.get(roomId)

  const liveRegistry = createLiveCharacterRegistry()
  const combatRegistry = createCombatRegistry()
  const live = {
    character: makeCharacter({
      _id: ME,
      name: '등반자',
      currentRoom: SOURCE,
      hpCurrent: HP,
      stats: [16, 10, 12, 10, 14],
      ...character,
    }),
    inventory: [],
  }
  liveRegistry.register(live)
  combatRegistry.register({ ...assemblePlayerCombatState(live, NO_FLAGS), hpCurrent: HP })

  const sendToCharacter = vi.fn()
  const logger = { warn: vi.fn(), error: vi.fn() }
  const sendToRoom = createRoomBroadcast({ sendToCharacter, logger })
  const resolveCharacterName = () => '등반자'
  const resolveActorFlags = () => ''
  const markCharacterDirty = vi.fn()
  const fall: MoveFallDeps = {
    liveRegistry,
    combatRegistry,
    firePlayerDeath: vi.fn(),
    resolveRoomById: resolveRoom,
    sendToCharacter,
    sendToRoom,
    revival: {
      ...makeRoomViewSources(),
      resolveCharacterName,
      resolveActorFlags,
      presence: { broadcastLeave: vi.fn(), broadcastJoin: vi.fn() },
    },
    logger,
  }
  const climb = createScriptedMrand(climbRolls)
  const tryMoveDeps: TryMoveDeps = {
    resolveRoom,
    currentHour: () => 12,
    broadcastLeave: vi.fn(),
    broadcastJoin: vi.fn(),
    onRoomEntered: noopOnRoomEntered,
    onRoomLeft: noopOnRoomLeft,
    stealthRng: () => 1,
    releaseStealth: noopReleaseStealth,
    climbRng: climb.rng,
    applyFall: createApplyFall({
      ...fall,
      markCharacterDirty,
      resolveCharacterName,
      resolveActorFlags,
    }),
  }
  const handler = createMoveHandler({
    liveRegistry,
    tryMoveDeps,
    markCharacterDirty,
    ...makeRoomViewSources(),
    resolveCharacterName,
    resolveActorFlags,
    now: () => NOW,
    fall,
  })
  handler({ type: 'world:move', direction: '위' }, { accountId: 'acc-1', characterId: ME })
  return { climb, currentRoom: liveRegistry.get(ME)?.character.currentRoom }
}

const HASTE = { haste: { until: NOW + 60, readyAt: NOW + 600 } }

describe('이동 핸들러 — 등반 낙상 저항의 유효 민첩(활보법)', () => {
  it('활성 기술이 없으면 굴림 30은 fall 50 아래라 낙상하고 출발 방에 남는다', () => {
    const { climb, currentRoom } = setup({}, [30, DAMAGE])

    expect(currentRoom).toBe(SOURCE)
    expect(climb.consumed()).toHaveLength(2)
  })

  it('활보법 활성이면 fall 30이라 굴림 30은 낙상이 아니고 도착 방으로 옮긴다', () => {
    const { climb, currentRoom } = setup({ selfBuffs: HASTE }, [30])

    expect(currentRoom).toBe(TARGET)
    expect(climb.consumed()).toEqual([[1, 100, 30]])
  })

  it('활보법 활성에서 굴림 29는 낙상이다 — 피해 굴림 범위가 fall 30 기준 [5, 18]이다', () => {
    const { climb, currentRoom } = setup({ selfBuffs: HASTE }, [29, DAMAGE])

    expect(currentRoom).toBe(SOURCE)
    expect(climb.consumed()).toEqual([
      [1, 100, 29],
      [5, 18, DAMAGE],
    ])
  })

  it('정리 전 만료값(until < now)이면 base 민첩 결과와 같다', () => {
    const { climb, currentRoom } = setup(
      { selfBuffs: { haste: { until: NOW - 1, readyAt: NOW + 600 } } },
      [30, DAMAGE],
    )

    expect(currentRoom).toBe(SOURCE)
    expect(climb.consumed()).toHaveLength(2)
  })
})
