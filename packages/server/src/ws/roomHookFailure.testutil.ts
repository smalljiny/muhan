import { vi } from 'vitest'
import type {
  Character,
  ClientCommand,
  CreatureInstance,
  ObjectInstance,
  ServerEvent,
} from 'shared'
import { SPELL_NO } from 'shared'
import { CLERIC } from '../combat/constants.js'
import { F_SET, MDINVI, MTALKS, OSPECI } from '../world/hexFlags.js'
import { RECALL_ROOM_ID } from '../world/recall.js'
import {
  flagsHex,
  makeExitTo,
  makeRoom,
  NO_FLAGS,
  roomFlags,
} from '../world/roomFixtures.testutil.js'
import { RNOTEL } from '../world/roomFlags.js'
import type { WorldMap } from '../world/worldMap.js'
import { CAST_OK, castCommand, knownSpells, nameOf } from './castFixtures.testutil.js'
import { buildGameCommandDeps } from './commandRegistryDeps.js'
import {
  ARENA,
  MISS,
  MONSTER_HIT,
  monster,
  player,
  spellsWith,
  type HarnessOptions,
  type LiveWorldHarness,
} from './creatureTickLiveWorld.testutil.js'
import { connectionOf } from './handlers/follow.testutil.js'
import { makePotion } from './handlers/itemUse.testutil.js'
import type { RoomHooks } from './isolatedRoomHooks.js'
import type { LiveWorldWiring } from './liveWorldWiring.js'
import { createNoopChannelAdapter } from './noopChannelAdapter.js'
import { createPermissivePermissionAdapter } from './permissivePermissionAdapter.js'
import { createCommandRegistry, dispatch } from './router.js'

/**
 * 방 훅 실패 통합 테스트의 이동 표와 던지는 훅(test-only). 모든 이동은 출발 방에서 도착 방(귀환 광장)으로 간다.
 * 출발 방은 RNOTEL이고 부활 방은 그래프에 없어 축지법 후보가 도착 방 하나다.
 */

export const SOURCE = ARENA
export const DEST = RECALL_ROOM_ID
export const MOVER = 'char-mover'
/** 대화 몬스터와 키워드 — 테스트 파일이 바꿔 끼운 말뭉치의 키와 같아야 한다. */
const TALKER = { name: '길잡이', level: 25 }
const TALK_KEYWORD = '이동'

export const EXIT = '북'
/** 대상 없는 `봐`. */
export const LOOK = {
  type: 'info:query',
  action: 'look',
  target: '',
} as const satisfies ClientCommand
const STONE_ID = 'stone-1'
const MONSTER_ID = `${SOURCE}:c0`
/** 축지법 목적지 추첨 — 후보가 하나라 `rng(1,1)`이다. */
const ONLY_CANDIDATE = 1
/** 도망 출구 굴림 성공값. */
const FLEE_PASS = 1

/** 적은 방만 처음부터 보이는, 지역이 없는 배치. */
export const worldMapWith = (...initiallyVisible: number[]): WorldMap => ({
  regions: new Map(),
  placeByRoomId: new Map(),
  initiallyVisibleRoomIds: new Set(initiallyVisible),
})

export type HookName = keyof RoomHooks

export interface HookControl {
  readonly wrap: (hooks: RoomHooks) => RoomHooks
  /** 이후 그 훅이 던지게 한다. */
  arm(hook: HookName, err: Error): void
  /** 훅이 불릴 때마다 실 훅보다 먼저 `listener`를 부른다. */
  onCall(listener: (hook: HookName, roomId: number) => void): void
}

/** 켜면 던지고, 켜기 전에는 실 훅을 부르는 방 훅. */
export function createHookControl(): HookControl {
  const failures = new Map<HookName, Error>()
  let onHook: ((hook: HookName, roomId: number) => void) | undefined
  const wrapOne =
    (hook: HookName, real: RoomHooks[HookName]): RoomHooks[HookName] =>
    (room, actor) => {
      onHook?.(hook, room.roomId)
      const failure = failures.get(hook)
      if (failure !== undefined) throw failure
      real(room, actor)
    }
  return {
    wrap: (hooks) => ({
      onRoomEntered: wrapOne('onRoomEntered', hooks.onRoomEntered),
      onRoomLeft: wrapOne('onRoomLeft', hooks.onRoomLeft),
    }),
    arm(hook, err) {
      failures.set(hook, err)
    },
    onCall(listener) {
      onHook = listener
    },
  }
}

export interface MoveCase {
  readonly name: string
  readonly character?: Partial<Character>
  readonly creature?: CreatureInstance
  readonly inventory?: readonly ObjectInstance[]
  /** 이동 한 번의 굴림 값. */
  readonly rolls: readonly number[]
  /** 이동을 일으키고 응답 이벤트를 돌려준다. push된 이벤트는 하네스가 모은다. */
  readonly act: (h: LiveWorldHarness) => readonly ServerEvent[]
}

/** 부팅과 같은 명령 묶음으로 라우터를 관통한다. */
export function run(
  wiring: LiveWorldWiring,
  characterId: string,
  command: ClientCommand,
): readonly ServerEvent[] {
  const registry = createCommandRegistry(
    createNoopChannelAdapter({ info: vi.fn() }),
    buildGameCommandDeps(wiring, wiring.liveWorldBinding, undefined, connectionOf),
  )
  const actor = { accountId: `acct-${characterId}`, characterId }
  return dispatch(registry, command, actor, createPermissivePermissionAdapter()).events
}

const commandCase = (
  name: string,
  command: ClientCommand,
  rolls: readonly number[] = [],
  scene: Pick<MoveCase, 'character' | 'creature' | 'inventory'> = {},
): MoveCase => ({ name, rolls, act: (h) => run(h.wiring, MOVER, command), ...scene })

/** 초인의 돌 — 특수 물약 pdice 5, `value`가 목적지다. */
const stone = makePotion({
  _id: STONE_ID,
  name: '초인의 돌',
  keys: ['돌'],
  magicpower: 0,
  shotscur: 1,
  shotsmax: 1,
  pdice: 5,
  value: DEST,
  owner: { type: 'character', id: MOVER },
  flags: F_SET(NO_FLAGS, OSPECI),
})

/** 이동자와 싸우는 약한 몬스터 — 도망은 싸울 때만 된다. */
const attacker = monster(MONSTER_ID, '고블린', { enemies: [MOVER], pdice: 1 })

export const WALK: MoveCase = commandCase('걷기', { type: 'world:move', direction: EXIT })

/** 명령으로 하는 이동 여섯 — 두 훅을 모두 시험한다. */
export const COMMAND_MOVES: readonly MoveCase[] = [
  WALK,
  commandCase('들어가기', { type: 'world:go', exit: EXIT }),
  commandCase('도망', { type: 'combat:flee' }, [FLEE_PASS], { creature: attacker }),
  commandCase('귀환', { type: 'world:recall' }),
  commandCase('축지법', castCommand(nameOf(SPELL_NO.STELEP)), [CAST_OK, ONLY_CANDIDATE], {
    character: { class: CLERIC, level: 50, mpCurrent: 50, spells: knownSpells(SPELL_NO.STELEP) },
  }),
  commandCase('초인의 돌', { type: 'item:drink', objectId: STONE_ID }, [], { inventory: [stone] }),
]

/** 자동 도주 — 몬스터에게 맞은 뒤 도망수치로 달아난다. 굴림은 명중·반격 빗맞음·출구다. */
export const AUTO_FLEE: MoveCase = {
  name: '자동 도주',
  character: { wimpy: { threshold: 1000 } },
  creature: attacker,
  rolls: [MONSTER_HIT, MISS, FLEE_PASS],
  act: (h) => {
    h.runCreatureTick()
    return []
  },
}

/** 대화 축지법 — 몬스터가 응답을 보낸 뒤 옮긴다. */
export const TALK_TELEPORT: MoveCase = commandCase(
  '대화 축지법',
  { type: 'talk:ask', target: TALKER.name, keyword: TALK_KEYWORD },
  // 직업 없는 몬스터는 주문 실패를 굴리지 않는다.
  [ONLY_CANDIDATE],
  {
    creature: monster(MONSTER_ID, TALKER.name, {
      level: TALKER.level,
      mpmax: 100,
      mpcur: 100,
      intelligence: 15,
      piety: 18,
      spells: spellsWith(SPELL_NO.STELEP),
      flags: flagsHex(MDINVI, MTALKS),
    }),
  },
)

/** 이동 사례의 하네스 옵션 — `others`는 함께 둘 구경꾼이다. */
export function harnessOptions(
  move: Pick<MoveCase, 'character' | 'creature' | 'inventory'>,
  control: HookControl,
  others: readonly Character[] = [],
): HarnessOptions {
  return {
    seeds: [player(MOVER, '나그네', SOURCE, move.character), ...others],
    arenaFlags: roomFlags(RNOTEL),
    arenaCreatures: move.creature === undefined ? [] : [structuredClone(move.creature)],
    inventories: { [MOVER]: move.inventory ?? [] },
    omitReviveRoom: true,
    extraRooms: [makeRoom({ roomId: DEST, name: '광장' })],
    wrapRoomHooks: control.wrap,
  }
}

/** 출발 방에서 도착 방으로 가는 하나뿐인 출구를 연다. */
export function openExit(h: LiveWorldHarness): void {
  h.arena.exits.push(makeExitTo(EXIT, DEST))
}
