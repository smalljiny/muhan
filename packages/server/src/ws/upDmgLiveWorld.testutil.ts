import { vi } from 'vitest'
import { characterSchema, type Character, type RoomNode, type ServerEvent } from 'shared'
import type { PlayerCombatState } from '../combat/playerState.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { createLiveCharacterRegistry, type LiveCharacter } from '../world/liveCharacterRegistry.js'
import { CHARACTERS_COLLECTION } from '../world/markCharacterDirty.js'
import { makeRoom } from '../world/roomFixtures.testutil.js'
import { createInstanceIdAllocator } from '../world/spawn.js'
import { createUpDmgExpiryBinding } from '../world/upDmgExpiryBinding.js'
import type { CharacterStatsEvent } from './characterStatsEvent.js'
import { emitEntryView } from './fsm/liveWorldEntry.js'
import { buildSessionLiveWorld } from './liveWorldBinding.js'
import {
  createLiveWorldWiring,
  type LiveWorldWiring,
  type LiveWorldWiringBundle,
} from './liveWorldWiring.js'

/**
 * 잠력격발(#249) 라이브 월드 공용 하네스(test-only) — 재시작 복원·만료 슬롯·명령·연마 통합 테스트가 공유한다.
 *
 * 실 `createLiveWorldWiring` 연결 경로만 탄다. 진입은 세션 FSM과 같은 `hydrate → place → emitEntryView`
 * 순서이고, 진입 뷰는 `buildSessionLiveWorld(wiring.liveWorldBinding)`로 조립한 실 `SessionLiveWorld`가 만든다.
 * 오프라인 보정(`shiftCharacterTimers`)·스탬프 시계(`createMarkCharacterDirty(bundle.markDirty, bundle.now)`)·
 * 배치 래퍼의 flags 합성을 mock으로 대체하지 않는다.
 *
 * 시계는 하네스의 가변 틱 하나를 묶음이 공유한다(운영의 `worldClock.currentTick()` 자리). `enter`는 hydrate 틱과
 * 배치 틱을 따로 받아, hydrate 직후 시계를 배치 틱으로 옮긴 뒤 place·진입 뷰를 실행한다 — 보정 결과와 소비
 * 시점 판정이 갈리는 경계(hydrate 틱 == until, 배치 틱 == until + 1)를 재현하기 위해서다.
 *
 * 만료 슬롯은 boot처럼 `createUpDmgExpiryBinding()`을 1회 만들어 묶음 `bindUpDmgExpiry`에 `bind`를 싣고,
 * 슬롯(`slot.run`)을 `runExpirySlot()`으로 노출한다. 재접속은 `flush()`(마지막 마킹 스냅샷을 저장 문서로 확정 —
 * write-behind flush 자리) 뒤 `enter`를 다시 부르는 것으로 재현한다.
 *
 * 기록:
 *  - `sent` — `sendToCharacter` 전송 시도(수신자·이벤트) 순서 그대로. `failSend`로 실패를 주입한 시도도 기록한
 *    뒤 던진다.
 *  - `entryEvents` — 진입 뷰가 낸 이벤트(세션 emit 자리).
 *  - `markedCharacters()` — `markCharacterDirty`가 묶음 `markDirty`로 넘긴 characters 스냅샷 순서 그대로.
 */

/** 시드 캐릭터 id. */
export const UP_DMG_CHARACTER_ID = 'char-up'
/** 시드 캐릭터 계정 id. */
export const UP_DMG_ACCOUNT_ID = 'account-up'
/** 시드 캐릭터가 서 있는 방. 출구가 없어 이동 게이트가 개입하지 않는다. */
export const UP_DMG_ROOM = 3

/** 저장 문서 시드 — 기본 캐릭터 위에 `lastSeenTick`·`upDmg`(와 그 밖의 필드)를 덮는다. */
export function seedUpDmgCharacter(overrides: Partial<Character> = {}): Character {
  return makeCharacter({
    _id: UP_DMG_CHARACTER_ID,
    accountId: UP_DMG_ACCOUNT_ID,
    currentRoom: UP_DMG_ROOM,
    ...overrides,
  })
}

/** `enter`의 시각 지정 — 배치 틱을 생략하면 hydrate 틱과 같다. */
interface UpDmgEnterTicks {
  readonly hydrateTick: number
  readonly placeTick?: number
}

/** 하네스 선택 — 송신 실패 주입. */
export interface UpDmgHarnessOptions {
  /** true를 돌려준 이벤트는 전송 시도를 기록한 뒤 던진다. */
  readonly failSend?: (event: ServerEvent) => boolean
}

export interface UpDmgLiveWorldHarness {
  readonly wiring: LiveWorldWiring
  readonly bundle: LiveWorldWiringBundle
  /** 묶음 logger spy. */
  readonly logger: {
    readonly warn: ReturnType<typeof vi.fn>
    readonly error: ReturnType<typeof vi.fn>
  }
  /** 전송 기록(`sendToCharacter`) — 수신자·이벤트 순서 그대로. */
  readonly sent: ReadonlyArray<{ readonly to: string; readonly event: ServerEvent }>
  /** 진입 뷰가 낸 이벤트(`world:room` → `inventory:snapshot` → `character:spells` → `character:stats` → `combat:state`). */
  readonly entryEvents: readonly ServerEvent[]
  now(): number
  setNow(tick: number): void
  /** hydrate(hydrateTick) → 시계를 placeTick으로 → place → 진입 뷰. 배치된 유효 엔트리를 돌려준다. */
  enter(ticks: UpDmgEnterTicks): Promise<LiveCharacter>
  /** 라이브 레지스트리의 현재 캐릭터 문서. 없으면 던진다. */
  live(): Character
  /** 등록 전투상태. 없으면 던진다. */
  state(): PlayerCombatState
  /** 진입 뷰의 `character:stats`. 없으면 던진다. */
  entryStats(): CharacterStatsEvent
  /** `markCharacterDirty`가 넘긴 characters 스냅샷(호출 순서). */
  markedCharacters(): readonly Character[]
  /** 잠력격발 만료 슬롯을 현재 시각으로 1회 실행한다. */
  runExpirySlot(): void
  /** 마지막 characters 마킹 스냅샷을 저장 문서로 확정한다(다음 `enter`의 hydrate가 읽는다). 없으면 던진다. */
  flush(): void
  /** 진입 뷰 기록을 비운다(재접속 전). */
  clearEntryEvents(): void
}

/** 저장 문서 하나를 시드로 한 잠력격발 라이브 월드 하네스를 조립한다. */
export function buildUpDmgHarness(
  seed: Character,
  options: UpDmgHarnessOptions = {},
): UpDmgLiveWorldHarness {
  const store = new Map<string, Character>([[seed._id, seed]])
  let clock = 0
  const now = (): number => clock

  const sent: Array<{ to: string; event: ServerEvent }> = []
  const entryEvents: ServerEvent[] = []
  const marked: Character[] = []
  const markDirty = vi.fn((collection: string, _id: string, snapshot: unknown): void => {
    // 스냅샷은 `status`를 뺀 전체 문서다(`CharacterSnapshot`) — 스키마 파싱으로 형태를 검증하고 기본값을 채운다.
    if (collection === CHARACTERS_COLLECTION) marked.push(characterSchema.parse(snapshot))
  })

  const logger = { warn: vi.fn(), error: vi.fn() }
  const upDmgExpiryBinding = createUpDmgExpiryBinding()
  const bundle: LiveWorldWiringBundle = {
    worldGraph: new Map<number, RoomNode>([[UP_DMG_ROOM, makeRoom({ roomId: UP_DMG_ROOM })]]),
    liveRegistry: createLiveCharacterRegistry(),
    characterRepo: {
      findById: (id) => Promise.resolve(store.get(id) ?? null),
      hydrateInventory: () => Promise.resolve([]),
    },
    spawnTemplates: new Map(),
    alloc: createInstanceIdAllocator(),
    markDirty,
    markDirtyRelocating: vi.fn(),
    peekPending: () => undefined,
    peekPendingObjects: () => [],
    whenUnfenced: () => Promise.resolve(),
    currentHour: () => 12,
    now,
    onRoomEntered: vi.fn(),
    onRoomLeft: vi.fn(),
    bindUpDmgExpiry: (handler) => upDmgExpiryBinding.bind(handler),
    logger,
  }
  const wiring = createLiveWorldWiring(bundle, {
    sendToCharacter: (to, event) => {
      sent.push({ to, event })
      if (options.failSend?.(event) === true) throw new Error(`송신 실패 주입: ${event.type}`)
    },
  })
  const sessionLiveWorld = buildSessionLiveWorld(wiring.liveWorldBinding)

  const live = (): Character => {
    const entry = bundle.liveRegistry.get(seed._id)
    if (entry === undefined) throw new Error(`라이브 엔트리 없음: ${seed._id}`)
    return entry.character
  }

  return {
    wiring,
    bundle,
    logger,
    sent,
    entryEvents,
    now,
    setNow: (tick) => {
      clock = tick
    },
    async enter({ hydrateTick, placeTick = hydrateTick }) {
      clock = hydrateTick
      const hydrated = await sessionLiveWorld.hydrate(seed._id)
      clock = placeTick
      const placed = sessionLiveWorld.place(hydrated)
      emitEntryView(sessionLiveWorld, placed, (event) => {
        entryEvents.push(event)
      })
      return placed
    },
    live,
    state: () => {
      const state = wiring.combatRegistry.get(seed._id)
      if (state === undefined) throw new Error(`전투상태 없음: ${seed._id}`)
      return state
    },
    entryStats: () => {
      const stats = entryEvents.find(
        (event): event is CharacterStatsEvent => event.type === 'character:stats',
      )
      if (stats === undefined) throw new Error('진입 뷰 character:stats 없음')
      return stats
    },
    markedCharacters: () => [...marked],
    runExpirySlot: () => upDmgExpiryBinding.slot.run(clock),
    flush: () => {
      const last = marked[marked.length - 1]
      if (last === undefined) throw new Error('확정할 마킹 스냅샷 없음')
      store.set(last._id, last)
    },
    clearEntryEvents: () => {
      entryEvents.length = 0
    },
  }
}
