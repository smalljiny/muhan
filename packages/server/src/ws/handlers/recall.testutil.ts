import { expect, vi, type Mock, type MockInstance } from 'vitest'
import type { Character, ClientCommand, RoomNode, ServerEvent } from 'shared'
import { makeRoom, makeRoomViewSources } from '../../world/roomFixtures.testutil.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import {
  createLiveCharacterRegistry,
  type LiveCharacterRegistry,
} from '../../world/liveCharacterRegistry.js'
import { noopReleaseStealth, type TryMoveBaseDeps } from '../../world/tryMove.js'
import { F_SET, PDINVI } from '../../world/hexFlags.js'
import { RECALL_ROOM_ID } from '../../world/recall.js'
import { createCombatRegistry, type CombatRegistry } from '../../combat/combatRegistry.js'
import { assemblePlayerCombatState } from '../../combat/assemblePlayerCombatState.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { normalizeHandlerEvents } from '../router.js'
import type { ActorContext } from '../actorContext.js'
import { createRoomBroadcast } from '../roomBroadcast.js'
import { createPresenceBroadcaster } from '../presenceBroadcaster.js'
import type { RecallHandlerDeps } from '../movementCommandDeps.js'
import { createRecallHandler } from './recall.js'

/**
 * world:recall 핸들러 테스트 하네스(`recall.test.ts`·`recall.sight.test.ts`).
 *
 * 방 송신기·presence 방송기는 실제 구현을 쓰고 수신자별 전송을 하나의 로그에 모아, 관찰 이벤트와 presence 사이의
 * 순서를 수신자 기준으로 본다.
 */

export const ME = 'char-me'
/** 출발 방의 평범한 관찰자. */
export const B = 'char-b'
/** 출발 방의 투명 감지(PDINVI) 관찰자. */
export const SEER = 'char-seer'
/** 광장의 평범한 관찰자. */
export const C = 'char-c'
export const SOURCE = 500
export const NOW = 1000
export const NAMES: Record<string, string> = {
  [ME]: '귀환자',
  [B]: '비',
  [SEER]: '혜안',
  [C]: '씨',
}

const actor: ActorContext = { accountId: 'acct-me', characterId: ME }
export const recall = (id?: string): ClientCommand =>
  id === undefined ? { type: 'world:recall' } : { type: 'world:recall', id }

export interface Fixture {
  readonly character?: Partial<Character>
  /** 출발 방 덮어쓰기(전투 몬스터 등). */
  readonly source?: Partial<RoomNode>
  /** 광장(1001)을 그래프에 두지 않는다. */
  readonly noPlaza?: boolean
  /** 광장 덮어쓰기(어두운 방·가려질 내용). */
  readonly plaza?: Partial<RoomNode>
  /** 출발 방 번호(기본 500, 1001이면 이미 광장). */
  readonly sourceId?: number
  /** 전투상태를 등록하고 hp·mp를 문서 값과 다르게 덮어쓴다. */
  readonly combat?: { readonly hpCurrent: number; readonly mpCurrent: number }
  /** 그래프에 더할 빈 방 번호(패거리 방 등). */
  readonly extraRooms?: readonly number[]
}

export function setup(fixture: Fixture = {}) {
  const sourceId = fixture.sourceId ?? SOURCE
  const source = makeRoom({
    roomId: sourceId,
    name: '출발방',
    occupants: new Set([ME, B, SEER]),
    ...fixture.source,
  })
  const plaza = makeRoom({
    roomId: RECALL_ROOM_ID,
    name: '광장',
    occupants: new Set([C]),
    ...fixture.plaza,
  })
  const baseRooms =
    fixture.noPlaza === true || sourceId === RECALL_ROOM_ID ? [source] : [source, plaza]
  const extras = (fixture.extraRooms ?? []).map((roomId) =>
    makeRoom({ roomId, name: `방${roomId}`, occupants: new Set<string>() }),
  )
  const rooms = [...baseRooms, ...extras]
  const graph = new Map<number, RoomNode>(rooms.map((room) => [room.roomId, room]))

  const character = makeCharacter({
    _id: ME,
    name: NAMES[ME],
    currentRoom: sourceId,
    hpCurrent: 40,
    mpCurrent: 30,
    ...fixture.character,
  })
  const registry: LiveCharacterRegistry = createLiveCharacterRegistry()
  registry.register({ character, inventory: [] })
  const register: MockInstance<LiveCharacterRegistry['register']> = vi.spyOn(registry, 'register')
  const get: MockInstance<LiveCharacterRegistry['get']> = vi.spyOn(registry, 'get')

  const combatRegistry: CombatRegistry = createCombatRegistry()
  if (fixture.combat !== undefined) {
    const state = assemblePlayerCombatState(
      { character, inventory: [] },
      composeCharacterFlags(character, NOW),
    )
    combatRegistry.register({ ...state, ...fixture.combat })
  }

  /** 관찰자 flags는 고정 표, 행위자 flags는 라이브 문서에서 합성한다(presence 방송기와 같은 출처). */
  const observerFlags: Record<string, string> = { [SEER]: F_SET('', PDINVI) }
  const resolveActorFlags = (id: string): string => {
    const fixed = observerFlags[id]
    if (fixed !== undefined) return fixed
    const live = registry.get(id)
    return live === undefined ? '' : composeCharacterFlags(live.character, NOW)
  }
  const resolveCharacterName = (id: string): string | undefined => NAMES[id]

  const log: Array<readonly [string, ServerEvent]> = []
  const logger: { error: Mock; warn: Mock } = { error: vi.fn(), warn: vi.fn() }
  const sendToRoom = createRoomBroadcast({
    sendToCharacter: (id, event) => log.push([id, event]),
    logger,
  })
  const presence = createPresenceBroadcaster({
    resolveCharacterName,
    resolveActorFlags,
    sendToRoom,
    logger,
  })
  const tryMoveDeps: TryMoveBaseDeps = {
    resolveRoom: vi.fn((roomId: number) => graph.get(roomId)),
    currentHour: () => 12,
    broadcastLeave: vi.fn(presence.broadcastLeave),
    broadcastJoin: vi.fn(presence.broadcastJoin),
    onRoomEntered: vi.fn(),
    onRoomLeft: vi.fn(),
    stealthRng: vi.fn(() => 1),
    releaseStealth: noopReleaseStealth,
  }
  const markCharacterDirty = vi.fn<(id: string, character: Character) => void>()
  const deps: RecallHandlerDeps = {
    ...makeRoomViewSources(),
    resolveCharacterName,
    resolveActorFlags,
    liveRegistry: registry,
    combatRegistry,
    tryMoveDeps,
    markCharacterDirty,
    sendToRoom,
    now: vi.fn(() => NOW),
    logger,
  }
  const handler = createRecallHandler(deps)
  const run = (command: ClientCommand = recall()): ServerEvent[] => [
    ...normalizeHandlerEvents(handler(command, actor)),
  ]
  /** 한 수신자가 받은 이벤트를 `종류[:단계]` 표지로 줄인다. */
  const timeline = (id: string): string[] =>
    log
      .filter(([to]) => to === id)
      .map(([, e]) => {
        if (e.type === 'world:recallObserved') return `recallObserved:${e.phase}`
        if (e.type === 'world:presence') return `presence:${e.change.change}`
        return e.type
      })
  return {
    run,
    deps,
    graph,
    source,
    plaza,
    registry,
    register,
    get,
    combatRegistry,
    tryMoveDeps,
    markCharacterDirty,
    log,
    timeline,
    logger,
  }
}

export type Harness = ReturnType<typeof setup>

/** 점유·라이브 문서·마킹·방송이 모두 그대로임을 단언한다. */
export function expectUntouched(h: Harness, before: Character): void {
  expect(h.source.occupants.has(ME)).toBe(true)
  expect(h.plaza.occupants.has(ME)).toBe(false)
  expect(h.registry.get(ME)?.character).toBe(before)
  expect(h.register).not.toHaveBeenCalled()
  expect(h.markCharacterDirty).not.toHaveBeenCalled()
  expect(h.tryMoveDeps.broadcastLeave).not.toHaveBeenCalled()
  expect(h.tryMoveDeps.broadcastJoin).not.toHaveBeenCalled()
  expect(h.log).toEqual([])
}
