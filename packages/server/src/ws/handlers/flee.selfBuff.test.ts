import { describe, expect, it, vi } from 'vitest'
import type { Character, RoomNode } from 'shared'
import {
  makeCreature,
  makeExitTo,
  makeRoom,
  makeRoomViewSources,
} from '../../world/roomFixtures.testutil.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { createLiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import { noopReleaseStealth, type TryMoveBaseDeps } from '../../world/tryMove.js'
import { createCombatRegistry } from '../../combat/combatRegistry.js'
import { runFlee, type FleeHandlerDeps } from './flee.js'

/**
 * `runFlee` 출구 선택 — 굴림 임계 `65 + bonus[dex]*5`의 민첩이 유효 민첩(`effectiveStatsAt`)이다
 * (class-self-buff-skills §3.4 now 행). 활성 기술이 없을 때의 값은 `flee.test.ts`·`flee.runFlee.test.ts`가 고정한다.
 *
 * base 민첩 10(bonus 0) → 임계 65, 굴림 65는 실패. 활보법 유효 민첩 25(bonus 4) → 임계 85, 굴림 65는 성공.
 */

const ME = 'char-1'
const SOURCE = 100
const TARGET = 200
const NOW = 50
const ROLL = 65

function setup(character: Partial<Character>) {
  const graph = new Map<number, RoomNode>([
    [
      SOURCE,
      makeRoom({
        roomId: SOURCE,
        name: '출발방',
        exits: [makeExitTo('북', TARGET)],
        occupants: new Set([ME]),
        creatures: [makeCreature('100:c0', '고블린', { enemies: [ME] })],
      }),
    ],
    [TARGET, makeRoom({ roomId: TARGET, name: '도착방', exits: [makeExitTo('남', SOURCE)] })],
  ])
  const registry = createLiveCharacterRegistry()
  registry.register({
    character: makeCharacter({
      _id: ME,
      currentRoom: SOURCE,
      stats: [10, 10, 10, 10, 10],
      ...character,
    }),
    inventory: [],
  })
  const tryMoveDeps: TryMoveBaseDeps = {
    resolveRoom: (roomId: number) => graph.get(roomId),
    currentHour: () => 12,
    broadcastLeave: vi.fn(),
    broadcastJoin: vi.fn(),
    onRoomEntered: vi.fn(),
    onRoomLeft: vi.fn(),
    stealthRng: vi.fn(() => 1),
    releaseStealth: noopReleaseStealth,
  }
  const deps: FleeHandlerDeps = {
    liveRegistry: registry,
    combatRegistry: createCombatRegistry(),
    tryMoveDeps,
    rng: vi.fn((_min: number, _max: number): number => ROLL),
    now: () => NOW,
    markCharacterDirty: vi.fn<(id: string, character: Character) => void>(),
    ...makeRoomViewSources(),
    resolveCharacterName: () => undefined,
    resolveActorFlags: () => '',
    releaseStealth: vi.fn(() => undefined),
  }
  return { deps, registry }
}

describe('runFlee — 유효 민첩(활보법)', () => {
  it('활성 기술이 없으면 굴림 65는 임계 65를 넘지 못해 실패한다', () => {
    const { deps } = setup({})

    expect(runFlee(deps, ME, NOW)).toEqual({
      kind: 'events',
      events: [{ type: 'combat:flee', outcome: { kind: 'failed' }, expLost: 0 }],
    })
  })

  it('활보법 활성이면 임계가 85로 올라 굴림 65로 출구를 고르고 도착 방으로 옮긴다', () => {
    const { deps, registry } = setup({
      selfBuffs: { haste: { until: NOW + 60, readyAt: NOW + 600 } },
    })

    const run = runFlee(deps, ME, NOW)

    expect(run.kind).toBe('events')
    expect(registry.get(ME)?.character.currentRoom).toBe(TARGET)
  })

  it('정리 전 만료값(until < now)이면 base 민첩 결과와 같다', () => {
    const { deps, registry } = setup({
      selfBuffs: { haste: { until: NOW - 1, readyAt: NOW + 600 } },
    })

    expect(runFlee(deps, ME, NOW)).toEqual({
      kind: 'events',
      events: [{ type: 'combat:flee', outcome: { kind: 'failed' }, expLost: 0 }],
    })
    expect(registry.get(ME)?.character.currentRoom).toBe(SOURCE)
  })
})
