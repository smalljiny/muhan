import { vi } from 'vitest'
import type { Character, ClientCommand, ObjectInstance, RoomNode, ServerEvent } from 'shared'
import { assemblePlayerCombatState } from '../../combat/assemblePlayerCombatState.js'
import { createCombatRegistry } from '../../combat/combatRegistry.js'
import type { PlayerCombatState } from '../../combat/playerState.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { RTRAIN } from '../../progression/train.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { hasFlag } from '../../world/door.js'
import {
  createLiveCharacterRegistry,
  type LiveCharacter,
} from '../../world/liveCharacterRegistry.js'
import { createMarkCharacterDirty } from '../../world/markCharacterDirty.js'
import { loadWorldGraph } from '../../world/worldGraph.js'
import type { ActorContext } from '../actorContext.js'
import { normalizeHandlerEvents } from '../router.js'
import { createClassChangeHandler, type ClassChangeHandlerDeps } from './classChange.js'

/**
 * 직업전환 핸들러 테스트 공용 픽스처 — `classChange.test.ts`·`classChange.markOrder.test.ts`·
 * `classChange.property.test.ts`가 공유한다.
 *
 * 방은 손으로 비트를 세우지 않고 실데이터(`data/world/rooms.json`)의 방을 그대로 쓴다 — 국술관(1015, 직업 2)·
 * 검무관(1017, 직업 4)·광장(1001, RTRAIN 없음)과 수련장 8방. 캐릭터는 공용 `makeCharacter`를 쓴다.
 */

const GRAPH = loadWorldGraph()

function realRoom(roomId: number): RoomNode {
  const room = GRAPH.get(roomId)
  if (room === undefined) throw new Error(`실데이터 방 ${roomId}이 없다`)
  return room
}

/** 국술관 — 직업 2(권법가) 수련장. */
export const ROOM_GUKSUL = realRoom(1015)
/** 검무관 — 직업 4(검사) 수련장. */
export const ROOM_GEOMMU = realRoom(1017)
/** 광장 — 수련장이 아니다. */
export const ROOM_PLAZA = realRoom(1001)
/** 실데이터 수련장(RTRAIN) 8방. */
export const TRAINING_ROOMS: readonly RoomNode[] = [...GRAPH.values()].filter((room) =>
  hasFlag(room.flags, RTRAIN),
)

/** 핸들러 시계 seam이 돌려주는 명령 시각. */
export const NOW = 7000
export const ACTOR_ID = 'char-1'
export const actor: ActorContext = { accountId: 'acct-1', characterId: ACTOR_ID }

export const OPEN: ClientCommand = { type: 'progress:classChangeOpen', id: 'open-1' }
export const CONFIRM: ClientCommand = { type: 'progress:classChange', id: 'confirm-1' }

/** 행위자 기본값 — 검사(4)·레벨 37·경험치 100,000(전환 문턱 정확히). */
export function makeActor(overrides: Partial<Character> = {}): Character {
  return makeCharacter({
    _id: ACTOR_ID,
    class: 4,
    level: 37,
    experience: 100000,
    currentRoom: ROOM_GUKSUL.roomId,
    ...overrides,
  })
}

/** 실명(PBLIND) 상태이상 — NOW에 활성. */
export const BLIND = { blind: { until: NOW + 100 } }

export interface SetupOptions {
  readonly character?: Character
  readonly inventory?: readonly ObjectInstance[]
  readonly room?: RoomNode
  /** 주면 이 hp·mp를 실은 전투상태를 등록한다. */
  readonly combat?: { hpCurrent: number; mpCurrent: number }
  /** 재조립(전투상태 register) 실패 주입. */
  readonly failCombatRegister?: boolean
  /** 원시 마킹 seam — 마킹 순서 테스트가 실 `DirtyTracker`를 꽂는다. */
  readonly markDirty?: (collection: string, id: string, snapshot: unknown) => void
}

/**
 * 핸들러 deps 조립기. 라이브 레지스트리·전투 레지스트리는 실물이고, `register`·`markCharacterDirty`·
 * 전투상태 `register`는 spy로 감싼다. `room`은 `setRoom`으로 열기와 확정 사이에 바꿀 수 있다.
 */
export function setup(options: SetupOptions = {}) {
  const character = options.character ?? makeActor()
  let room: RoomNode | undefined = options.room ?? ROOM_GUKSUL
  const registry = createLiveCharacterRegistry()
  const realCombat = createCombatRegistry()
  const live: LiveCharacter = { character, inventory: options.inventory ?? [] }
  registry.register(live)
  if (options.combat !== undefined) {
    realCombat.register(
      assemblePlayerCombatState(live, composeCharacterFlags(character, NOW), {
        ...options.combat,
        nextAttackAt: 0,
        nextCastAt: 0,
        charmList: [],
        charmedPlayers: [],
        charmedUntil: 0,
      }),
    )
  }
  const combatRegister = vi.fn((state: PlayerCombatState) => {
    if (options.failCombatRegister === true) throw new Error('재조립 실패 주입')
    realCombat.register(state)
  })
  const liveRegister = vi.fn((next: LiveCharacter) => registry.register(next))
  const rawMark = vi.fn(options.markDirty ?? (() => undefined))
  const markCharacterDirty = vi.fn(createMarkCharacterDirty(rawMark, () => NOW))
  const deps: ClassChangeHandlerDeps = {
    liveRegistry: { get: (id: string) => registry.get(id), register: liveRegister },
    combatRegistry: { get: (id: string) => realCombat.get(id), register: combatRegister },
    resolveRoom: (_characterId: string) => room,
    markCharacterDirty,
    now: () => NOW,
  }
  const handler = createClassChangeHandler(deps)
  return {
    registry,
    realCombat,
    combatRegister,
    liveRegister,
    markCharacterDirty,
    /** 지금 라이브 문서. */
    current: (): Character | undefined => registry.get(ACTOR_ID)?.character,
    setRoom: (next: RoomNode | undefined): void => {
      room = next
    },
    /** 라이브 문서를 바꾼다(열기와 확정 사이의 상태 변화 흉내 — spy를 거치지 않는다). */
    setCharacter: (next: Character): void => {
      const entry = registry.get(ACTOR_ID)
      if (entry === undefined) throw new Error(`라이브 엔트리 ${ACTOR_ID}이 없다`)
      registry.register({ ...entry, character: next })
    },
    run: (command: ClientCommand): readonly ServerEvent[] =>
      normalizeHandlerEvents(handler(command, actor)),
  }
}

export type ClassChangeHarness = ReturnType<typeof setup>

/** 상태·마킹이 바뀌지 않았는지 보는 호출 수 묶음. */
export function sideEffectCounts(h: ClassChangeHarness): {
  register: number
  mark: number
  combatRegister: number
} {
  return {
    register: h.liveRegister.mock.calls.length,
    mark: h.markCharacterDirty.mock.calls.length,
    combatRegister: h.combatRegister.mock.calls.length,
  }
}

export const NO_SIDE_EFFECTS = { register: 0, mark: 0, combatRegister: 0 }
