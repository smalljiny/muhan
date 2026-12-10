import { describe, expect, it, vi } from 'vitest'
import type { Character, RoomNode } from 'shared'
import { makeCreature, makeExitTo, makeRoom } from '../../world/roomFixtures.testutil.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { createLiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import { noopReleaseStealth, type TryMoveDeps } from '../../world/tryMove.js'
import { createCombatRegistry } from '../../combat/combatRegistry.js'
import { normalizeHandlerEvents } from '../router.js'
import { createFleeHandler, runFlee, type FleeHandlerDeps } from './flee.js'

/**
 * `runFlee` 실행 코어 직접 테스트 — FleeRun 세 갈래(비전투·이벤트·내부 오류)와 명령 경로와의 굴림 수 동일성을
 * 고정한다. 명령 응답 매핑은 flee.test.ts가 따로 고정한다.
 */

const ME = 'char-1'
const SOURCE = 100
const TARGET = 200
const NOW = 50

function setup(options: { fighting?: boolean; live?: boolean; rooms?: boolean } = {}) {
  const { fighting = true, live = true, rooms = true } = options
  const graph = new Map<number, RoomNode>()
  if (rooms) {
    graph.set(
      SOURCE,
      makeRoom({
        roomId: SOURCE,
        name: '출발방',
        exits: [makeExitTo('북', TARGET)],
        occupants: new Set([ME]),
        creatures: [makeCreature('100:c0', '고블린', { enemies: fighting ? [ME] : [] })],
      }),
    )
    graph.set(
      TARGET,
      makeRoom({ roomId: TARGET, name: '도착방', exits: [makeExitTo('남', SOURCE)] }),
    )
  }
  const registry = createLiveCharacterRegistry()
  if (live) {
    registry.register({
      character: makeCharacter({ _id: ME, currentRoom: SOURCE, experience: 1000 }),
      inventory: [],
    })
  }
  const tryMoveDeps: TryMoveDeps = {
    resolveRoom: (roomId: number) => graph.get(roomId),
    currentHour: () => 12,
    broadcastLeave: vi.fn(),
    broadcastJoin: vi.fn(),
    onRoomEntered: vi.fn(),
    onRoomLeft: vi.fn(),
    stealthRng: vi.fn(() => 1),
    releaseStealth: noopReleaseStealth,
  }
  const rng = vi.fn((_min: number, _max: number): number => 1)
  const deps: FleeHandlerDeps = {
    liveRegistry: registry,
    combatRegistry: createCombatRegistry(),
    tryMoveDeps,
    rng,
    now: () => NOW,
    markCharacterDirty: vi.fn<(id: string, character: Character) => void>(),
    resolveCharacterName: () => undefined,
    isOccupantHidden: () => false,
    releaseStealth: vi.fn(() => undefined),
  }
  return { deps, rng }
}

describe('runFlee', () => {
  it('비전투면 not-fighting이고 굴림·이벤트가 없다', () => {
    const { deps, rng } = setup({ fighting: false })
    expect(runFlee(deps, ME, NOW)).toEqual({ kind: 'not-fighting' })
    expect(rng).not.toHaveBeenCalled()
  })

  it('라이브 미등록이면 internal이다(error 이벤트를 만들지 않는다)', () => {
    const { deps, rng } = setup({ live: false })
    const run = runFlee(deps, ME, NOW)
    expect(run.kind).toBe('internal')
    expect(run).not.toHaveProperty('events')
    expect(rng).not.toHaveBeenCalled()
  })

  it('출발 방을 해석하지 못하면 internal이다(error 이벤트를 만들지 않는다)', () => {
    const { deps, rng } = setup({ rooms: false })
    const run = runFlee(deps, ME, NOW)
    expect(run.kind).toBe('internal')
    expect(run).not.toHaveProperty('events')
    expect(rng).not.toHaveBeenCalled()
  })

  it('전 굴림 실패면 events([combat:flee{failed}])다', () => {
    const { deps, rng } = setup()
    rng.mockImplementation(() => 100)
    expect(runFlee(deps, ME, NOW)).toEqual({
      kind: 'events',
      events: [{ type: 'combat:flee', outcome: { kind: 'failed' }, expLost: 0 }],
    })
  })

  it('fled면 events가 combat:flee → world:room 순서다', () => {
    const { deps } = setup()
    const run = runFlee(deps, ME, NOW)
    expect(run.kind).toBe('events')
    if (run.kind !== 'events') return
    expect(run.events.map((event) => event.type)).toEqual(['combat:flee', 'world:room'])
    expect(run.events[0]).toMatchObject({ outcome: { kind: 'fled', direction: '북' } })
  })

  it('rng 호출 수가 같은 시나리오의 명령 경로와 같다', () => {
    const direct = setup()
    runFlee(direct.deps, ME, NOW)
    const viaCommand = setup()
    const handler = createFleeHandler(viaCommand.deps)
    normalizeHandlerEvents(
      handler({ type: 'combat:flee' }, { accountId: 'acct-1', characterId: ME }),
    )
    expect(direct.rng.mock.calls.length).toBeGreaterThan(0)
    expect(direct.rng.mock.calls.length).toBe(viaCommand.rng.mock.calls.length)
  })
})
