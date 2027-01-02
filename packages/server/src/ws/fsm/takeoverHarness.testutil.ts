import { vi } from 'vitest'
import type { Character, CreatureInstance, ObjectInstance, RoomNode, ServerEvent } from 'shared'
import {
  createSeededAuthAdapter,
  SEED_ACCOUNT_ID,
  SEED_CHARACTER_ID,
} from '../../auth/seedSessionAuth.testutil.js'
import { createCombatRegistry, type CombatRegistry } from '../../combat/combatRegistry.js'
import { createCombatTimerMemory } from '../../combat/combatTimerMemory.js'
import { createCreatureLedgers } from '../../combat/creatureLedgers.js'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { createMarkObjectDeleted, OBJECTS_COLLECTION } from '../../save/markObjectDeleted.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import type { LiveCharacterEntry } from '../../world/liveCharacterEntry.js'
import {
  createLiveCharacterRegistry,
  type LiveCharacter,
  type LiveCharacterRegistry,
} from '../../world/liveCharacterRegistry.js'
import { CHARACTERS_COLLECTION, createMarkCharacterDirty } from '../../world/markCharacterDirty.js'
import { makeRoom, makeRoomViewSources } from '../../world/roomFixtures.testutil.js'
import { createCombatStateNotifier } from '../combatStateNotifier.js'
import { createConnectionContext, type ConnectionContext } from '../connection.js'
import { createReleaseEnmityCleanup } from '../enmityLifecycleWiring.js'
import { assembleLiveEntry, wrapLiveEntryWithCombat } from '../liveEntryWiring.js'
import { createLiveSessionLifecycleAdapter } from '../liveSessionLifecycleAdapter.js'
import { buildSessionLiveWorld } from '../liveWorldBinding.js'
import { createPlayTimeLedger } from '../playTimeWiring.js'
import { makeGate, type Gate } from '../reconnectRevert.testutil.js'
import { createResolveDisconnect } from '../resolveDisconnect.js'
import { createSessionLifecycle } from '../sessionLifecycle.js'
import { createSessionRegistry } from '../sessionRegistry.js'
import { ConnectionState, handleSessionFrame, type SessionContext } from './sessionFsm.js'

/**
 * 인계 로그인(#421) 하네스 — 진입 코어·전투상태 래퍼·라이브·세션 레지스트리·종결 어댑터를 프로덕션과 같은
 * 순서로 잇는다. 저장소와 저장 대기열만 가짜다. 대기열은 flush하지 않아 저장소 문서는 처음 값에 머문다.
 * 순서는 `holdRead`가 돌려주는 게이트로만 만들고 grace·idle 타이머는 걸지 않는다.
 */
export const CHAR = SEED_CHARACTER_ID
export const ROOM_OLD = 11
export const ROOM_NEW = 12
export const KEPT = 'obj-kept'
export const DROPPED = 'obj-dropped'
const NOW = 0

/** 붙잡은 저장소 읽기 한 번. `reached`가 풀리면 hydrate가 거기서 멈춰 있다. */
export interface HeldRead {
  readonly reached: Promise<void>
  open(): void
}

export interface Client {
  readonly ctx: ConnectionContext
  readonly events: ServerEvent[]
  readonly enterWorld: ReturnType<typeof vi.fn<SessionContext['enterWorld']>>
  frame(frame: unknown): Promise<void>
  /** 캐릭터를 고른다. */
  select(): Promise<void>
  /** 소켓이 끊긴다 — 월드에 있었으면 link-dead가 된다. */
  drop(): void
  /** `끝` 명령처럼 grace 없이 종결한다. */
  quit(): void
}

export interface TakeoverHarness {
  readonly entry: LiveCharacterEntry
  readonly liveRegistry: LiveCharacterRegistry
  readonly combatRegistry: CombatRegistry
  readonly findById: ReturnType<typeof vi.fn<(id: string) => Promise<Character>>>
  readonly hydrateInventory: ReturnType<typeof vi.fn<(id: string) => Promise<ObjectInstance[]>>>
  readonly broadcastJoin: ReturnType<typeof vi.fn>
  readonly onRoomEntered: ReturnType<typeof vi.fn>
  /** 저장 대기열 — `<컬렉션>:<id>` → 마지막 스냅샷. */
  readonly saves: ReadonlyMap<string, unknown>
  /** 다음에 오는 저장소 읽기 한 번을 붙잡는다. 여러 번 부르면 부른 순서대로 걸린다. */
  holdRead(): HeldRead
  /** 캐릭터 저장 표시가 던지게 한다 — 종결 어댑터가 `release` 전에 실패한다. */
  failCharacterSave(): void
  setWallMs(ms: number): void
  tickPlayTime(): void
  connect(): Client
  live(): LiveCharacter
  /** 방 이동 핸들러처럼 점유와 문서를 함께 옮긴다. */
  move(roomId: number): void
  patch(patch: Partial<Character>): void
  /** 물건을 버린다 — 소지품에서 빼고 툼스톤을 저장 대기열에 넣는다. */
  dropItem(objectId: string): void
  /** 그 캐릭터가 점유한 방 번호 전부. */
  occupiedRooms(): number[]
}

function ownedItem(id: string, name: string): ObjectInstance {
  return makeObjectInstance({ _id: id, name, owner: { type: 'character', id: CHAR } })
}

export interface TakeoverHarnessOptions {
  /** 옛 방에 둘 몬스터. 주면 종결의 적대 정리가 가짜 대신 실물로 돈다. */
  readonly creatures?: readonly CreatureInstance[]
}

export function createTakeoverHarness({ creatures }: TakeoverHarnessOptions = {}): TakeoverHarness {
  const rooms = new Map([ROOM_OLD, ROOM_NEW].map((roomId) => [roomId, makeRoom({ roomId })]))
  rooms.get(ROOM_OLD)?.creatures.push(...(creatures ?? []))
  const liveRegistry = createLiveCharacterRegistry()
  const combatRegistry = createCombatRegistry()
  const logger = { warn: vi.fn(), error: vi.fn() }

  const saves = new Map<string, unknown>()
  let characterSaveFails = false
  const enqueue = (collection: string, id: string, snapshot: unknown): void => {
    if (characterSaveFails && collection === CHARACTERS_COLLECTION)
      throw new Error('저장 표시 실패')
    saves.set(`${collection}:${id}`, snapshot)
  }
  const markCharacterDirty = createMarkCharacterDirty(enqueue, () => NOW)
  const markObjectDeleted = createMarkObjectDeleted(enqueue)

  const held: { readonly reached: Gate; readonly opened: Gate }[] = []
  const findById = vi.fn(async (id: string): Promise<Character> => {
    const gate = held.shift()
    gate?.reached.open()
    await gate?.opened.promise
    return makeCharacter({
      _id: id,
      accountId: SEED_ACCOUNT_ID,
      currentRoom: ROOM_OLD,
      gold: 100,
      hpCurrent: 30,
      mpCurrent: 15,
      playedSeconds: 100,
    })
  })
  const hydrateInventory = vi.fn((_id: string): Promise<ObjectInstance[]> =>
    Promise.resolve([ownedItem(KEPT, '단검'), ownedItem(DROPPED, '방패')]),
  )

  const broadcastJoin = vi.fn()
  const onRoomEntered = vi.fn()
  const resolveRoom = (roomId: number): RoomNode | undefined => rooms.get(roomId)
  const entryCore = assembleLiveEntry(
    {
      characterRepo: { findById, hydrateInventory },
      liveRegistry,
      peekPending: (collection, id) => saves.get(`${collection}:${id}`),
      peekPendingObjects: () =>
        [...saves].filter(([key]) => key.startsWith(`${OBJECTS_COLLECTION}:`)).map(([, s]) => s),
      whenUnfenced: () => Promise.resolve(),
      now: () => NOW,
      logger,
    },
    { resolveRoom, broadcastJoin, broadcastLeave: vi.fn(), onRoomEntered, onRoomLeft: vi.fn() },
  )
  const entry = wrapLiveEntryWithCombat(entryCore, {
    combatRegistry,
    now: () => NOW,
    logger,
    clearEnmity:
      creatures === undefined
        ? vi.fn()
        : createReleaseEnmityCleanup(rooms, createCreatureLedgers(), logger),
    combatTimers: createCombatTimerMemory(),
  })

  let wallMs = 0
  const playTime = createPlayTimeLedger({
    liveRegistry,
    combatRegistry,
    markCharacterDirty,
    wallNowMs: () => wallMs,
    logger,
  })
  const sessionRegistry = createSessionRegistry({ clearTimeoutFn: vi.fn() })
  const resolveDisconnect = createResolveDisconnect({
    registry: sessionRegistry,
    port: createLiveSessionLifecycleAdapter({
      liveRegistry,
      release: (id) => entry.release(id),
      markCharacterDirty,
      combatRegistry,
      settlePlayTime: playTime.settle,
    }),
    teardown: vi.fn(),
    logPortFailure: vi.fn(),
    clearTimeoutFn: vi.fn(),
  })
  const lifecycle = createSessionLifecycle({
    registry: sessionRegistry,
    resolveDisconnect,
    graceMs: () => 60_000,
    idleMs: () => 60_000,
    now: () => 0,
    createIdle: () => ({ arm: vi.fn(), clear: vi.fn() }),
    setTimeoutFn: vi.fn(() => ({})) as unknown as typeof setTimeout,
  })
  const viewSources = makeRoomViewSources()
  const liveWorld = buildSessionLiveWorld({
    ...viewSources,
    entry,
    resolveRoom,
    now: () => NOW,
    combatState: createCombatStateNotifier({
      liveRegistry,
      resolveRoom: (id) => rooms.get(liveRegistry.get(id)?.character.currentRoom ?? -1),
      sightSources: viewSources,
      sendToCharacter: vi.fn(),
      logger,
    }),
  })

  const live = (): LiveCharacter => {
    const current = liveRegistry.get(CHAR)
    if (current === undefined) throw new Error('라이브 엔트리가 없다')
    return current
  }
  const patch = (changes: Partial<Character>): void => {
    const current = live()
    liveRegistry.register({ ...current, character: { ...current.character, ...changes } })
  }

  function connect(): Client {
    const ctx = createConnectionContext()
    const events: ServerEvent[] = []
    const enterWorld = vi.fn((characterId: string) =>
      lifecycle.enterWorld(ctx, SEED_ACCOUNT_ID, characterId),
    )
    const session: SessionContext = {
      account: { accountId: SEED_ACCOUNT_ID },
      sessionAuth: createSeededAuthAdapter(),
      emit: (event) => void events.push(event),
      rearmDeadline: vi.fn(),
      clearDeadline: vi.fn(),
      enterWorld,
      isClosed: () => ctx.closed,
      liveWorld,
    }
    const frame = (input: unknown): Promise<void> => handleSessionFrame(ctx, session, input)
    return {
      ctx,
      events,
      enterWorld,
      frame,
      select: () => frame({ type: 'session:selectCharacter', characterId: CHAR }),
      drop() {
        ctx.closed = true
        lifecycle.handleClose(ctx)
      },
      quit() {
        const binding = sessionRegistry.get(CHAR)
        if (ctx.state !== ConnectionState.command || binding?.connection !== ctx) {
          throw new Error('월드에 있는 세션만 끝낼 수 있다')
        }
        resolveDisconnect(binding, 'quit')
      },
    }
  }

  return {
    entry,
    liveRegistry,
    combatRegistry,
    findById,
    hydrateInventory,
    broadcastJoin,
    onRoomEntered,
    saves,
    holdRead() {
      const read = { reached: makeGate(), opened: makeGate() }
      held.push(read)
      return { reached: read.reached.promise, open: () => read.opened.open() }
    },
    failCharacterSave() {
      characterSaveFails = true
    },
    setWallMs(ms) {
      wallMs = ms
    },
    tickPlayTime: playTime.tick,
    connect,
    live,
    move(roomId) {
      rooms.get(live().character.currentRoom)?.occupants.delete(CHAR)
      rooms.get(roomId)?.occupants.add(CHAR)
      patch({ currentRoom: roomId })
    },
    patch,
    dropItem(objectId) {
      const current = live()
      liveRegistry.register({
        ...current,
        inventory: current.inventory.filter((item) => item._id !== objectId),
      })
      markObjectDeleted(objectId)
    },
    occupiedRooms: () =>
      [...rooms.values()].filter((room) => room.occupants.has(CHAR)).map((room) => room.roomId),
  }
}
