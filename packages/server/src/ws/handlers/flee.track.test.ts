import { describe, expect, it, vi } from 'vitest'
import type { Character, RoomNode } from 'shared'
import {
  makeCreature,
  makeExitTo,
  makeRoom,
  makeRoomViewSources,
  roomFlags,
} from '../../world/roomFixtures.testutil.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { createLiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import { RPTRAK } from '../../world/roomFlags.js'
import { noopReleaseStealth, type TryMoveBaseDeps } from '../../world/tryMove.js'
import { createCombatRegistry } from '../../combat/combatRegistry.js'
import { runFlee, type FleeHandlerDeps } from './flee.js'

/**
 * 도망 흔적 기록 — 원본 `flee`(command7.c:102-103)는 출구가 정해지고 은신을 푼 뒤, 대상 방 레벨·정원 판정
 * (:115-120·:125) 앞에서 출발 방이 RPTRAK가 아니면 `rom_ptr->track`에 나간 출구 이름을 쓴다.
 * 그래서 `fled`·`bounced`는 흔적을 남기고, 출구를 정하기 전에 끝나는 `failed`·`not-fighting`은 남기지 않는다.
 */

const ME = 'char-1'
const SOURCE = 100
const TARGET = 200
const NOW = 50
/** 출구 이름 — 기록되면 출발 방 `track`이 이 값이 된다. */
const EXIT = '북'
/** 미리 깔린 흔적 — 기록이 없으면 그대로 남는다. */
const PRIOR = '서'

interface SetupOptions {
  readonly fighting?: boolean
  readonly sourceFlags?: number[]
  readonly target?: Partial<RoomNode>
}

function setup({ fighting = true, sourceFlags, target = {} }: SetupOptions = {}) {
  const source = makeRoom({
    roomId: SOURCE,
    exits: [makeExitTo(EXIT, TARGET)],
    occupants: new Set([ME]),
    creatures: [makeCreature('100:c0', '고블린', { enemies: fighting ? [ME] : [] })],
    track: PRIOR,
    ...(sourceFlags === undefined ? {} : { flags: sourceFlags }),
  })
  const targetRoom = makeRoom({
    roomId: TARGET,
    exits: [makeExitTo('남', SOURCE)],
    track: PRIOR,
    ...target,
  })
  const graph = new Map<number, RoomNode>([
    [SOURCE, source],
    [TARGET, targetRoom],
  ])
  const registry = createLiveCharacterRegistry()
  registry.register({
    character: makeCharacter({ _id: ME, currentRoom: SOURCE, experience: 1000 }),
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
  const rng = vi.fn((_min: number, _max: number): number => 1)
  const deps: FleeHandlerDeps = {
    liveRegistry: registry,
    combatRegistry: createCombatRegistry(),
    tryMoveDeps,
    rng,
    now: () => NOW,
    markCharacterDirty: vi.fn<(id: string, character: Character) => void>(),
    ...makeRoomViewSources(),
    resolveCharacterName: () => undefined,
    resolveActorFlags: () => '',
    releaseStealth: vi.fn(() => undefined),
  }
  return { deps, rng, source, targetRoom }
}

/** 이벤트 열의 첫 `combat:flee` outcome 종류. */
function outcomeKind(run: ReturnType<typeof runFlee>): string {
  if (run.kind !== 'events') return run.kind
  const head = run.events[0]
  return head?.type === 'combat:flee' ? head.outcome.kind : 'none'
}

describe('runFlee 흔적 기록(command7.c:102-103)', () => {
  it('fled면 출발 방 track이 나간 출구 이름이 되고 도착 방은 그대로다', () => {
    const { deps, source, targetRoom } = setup()
    expect(outcomeKind(runFlee(deps, ME, NOW))).toBe('fled')
    expect(source.track).toBe(EXIT)
    expect(targetRoom.track).toBe(PRIOR)
  })

  it('bounced(대상 방 레벨)여도 출발 방에 흔적이 남는다', () => {
    // command7.c:102-103 기록 → :115-120 레벨 되돌아옴
    const { deps, source } = setup({ target: { lolevel: 99 } })
    expect(outcomeKind(runFlee(deps, ME, NOW))).toBe('bounced')
    expect(source.track).toBe(EXIT)
  })

  it('failed(전 굴림 실패)면 기록하지 않는다', () => {
    const { deps, rng, source } = setup()
    rng.mockImplementation(() => 100)
    expect(outcomeKind(runFlee(deps, ME, NOW))).toBe('failed')
    expect(source.track).toBe(PRIOR)
  })

  it('not-fighting이면 기록하지 않는다', () => {
    const { deps, source } = setup({ fighting: false })
    expect(outcomeKind(runFlee(deps, ME, NOW))).toBe('not-fighting')
    expect(source.track).toBe(PRIOR)
  })

  it('RPTRAK 출발 방은 fled여도 흔적이 바뀌지 않는다', () => {
    const { deps, source } = setup({ sourceFlags: roomFlags(RPTRAK) })
    expect(outcomeKind(runFlee(deps, ME, NOW))).toBe('fled')
    expect(source.track).toBe(PRIOR)
  })
})
