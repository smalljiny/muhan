import { describe, it, expect, vi } from 'vitest'
import type { Character, RoomNode } from 'shared'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { createInstanceIdAllocator } from '../world/spawn.js'
import { makeRoom } from '../world/roomFixtures.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { CHARACTERS_COLLECTION } from '../world/markCharacterDirty.js'
import { INDEFINITE_UNTIL } from '../combat/statusEffects.js'
import {
  createLiveWorldWiring,
  type LiveWorldWiring,
  type LiveWorldWiringBundle,
} from './liveWorldWiring.js'

/**
 * liveWorldWiring — 저장 → 오프라인 경과 → 재진입의 영속 타이머 보정(#250, 스펙 G2·G3·G4·D5·D10·D11).
 *
 * 실 `createLiveWorldWiring` 연결 경로만 탄다: 진입은 `entry.hydrate → entry.place`, 종료는
 * `lifecyclePort.onSessionEnd`(전투상태 되쓰기 → 묶음 `now`로 스탬프하는 markCharacterDirty → release)다.
 * 보정 함수·스탬프 시계를 mock으로 대체하지 않는다 — 운영 연결이 주입하는 `shiftCharacterTimers`와
 * `createMarkCharacterDirty(bundle.markDirty, bundle.now)`가 그대로 돈다.
 *
 * 저장소는 `Map<string, Character>` 하나다. 두 가지 flush 모드를 둔다:
 *  - `flushed`: `markDirty`가 스냅샷을 저장 문서에 바로 병합한다(flush 완료 모사, 스냅샷이 싣지 않는
 *    `status`는 저장 문서 값이 남는다).
 *  - `pending`: `markDirty`가 pending 맵에만 쌓고 `peekPending`이 `_id`를 벗겨 돌려준다
 *    (`SaveEngine.peekPending`의 `stripImmutableId` 미러) — release 뒤 flush 전 재진입.
 *
 * 묶음 `now`는 테스트가 올리는 가변 틱이다(운영의 `worldClock.currentTick()` 자리).
 */

const ROOM_ID = 3
const CHARACTER_ID = 'char-1'
const ACCOUNT_ID = 'account-1'
/** 버프 키 — 카탈로그 주문번호(값에 의미 없음). */
const BUFF_SPELL = 5

type FlushMode = 'flushed' | 'pending'

interface Fixture {
  readonly wiring: LiveWorldWiring
  readonly bundle: LiveWorldWiringBundle
  readonly store: Map<string, Character>
  readonly pending: Map<string, unknown>
  readonly setTick: (value: number) => void
}

function makeFixture(seed: Character, mode: FlushMode = 'flushed'): Fixture {
  const store = new Map<string, Character>([[seed._id, seed]])
  const pending = new Map<string, unknown>()
  let tick = 0

  const markDirty = (collection: string, id: string, snapshot: unknown): void => {
    if (collection !== CHARACTERS_COLLECTION) return
    if (mode === 'pending') {
      pending.set(id, snapshot)
      return
    }
    const current = store.get(id)
    store.set(id, { ...current, ...(snapshot as Partial<Character>) } as Character)
  }

  const peekPending = (collection: string, id: string): unknown => {
    if (collection !== CHARACTERS_COLLECTION) return undefined
    const snapshot = pending.get(id)
    if (typeof snapshot !== 'object' || snapshot === null) return snapshot
    const { _id: _ignored, ...rest } = snapshot as Record<string, unknown>
    return rest
  }

  const bundle: LiveWorldWiringBundle = {
    worldGraph: new Map<number, RoomNode>([[ROOM_ID, makeRoom({ roomId: ROOM_ID })]]),
    liveRegistry: createLiveCharacterRegistry(),
    characterRepo: {
      findById: (id) => Promise.resolve(store.get(id) ?? null),
      hydrateInventory: () => Promise.resolve([]),
    },
    spawnTemplates: new Map(),
    alloc: createInstanceIdAllocator(),
    markDirty,
    markDirtyRelocating: vi.fn(),
    peekPending,
    peekPendingObjects: () => [],
    whenUnfenced: () => Promise.resolve(),
    currentHour: () => 12,
    now: () => tick,
    onRoomEntered: vi.fn(),
    onRoomLeft: vi.fn(),
    logger: { warn: vi.fn(), error: vi.fn() },
  }

  return {
    wiring: createLiveWorldWiring(bundle),
    bundle,
    store,
    pending,
    setTick: (value) => {
      tick = value
    },
  }
}

/** 세션 진입 경로 그대로 `hydrate → place`를 실행한다. */
async function enter(f: Fixture): Promise<void> {
  const { entry } = f.wiring.liveWorldBinding
  entry.place(await entry.hydrate(CHARACTER_ID))
}

/** 세션 종료 경로(grace 만료) — 종료 스냅샷 마킹 뒤 release한다. */
function endSession(f: Fixture): void {
  f.wiring.lifecyclePort.onSessionEnd({
    accountId: ACCOUNT_ID,
    characterId: CHARACTER_ID,
    reason: 'graceExpired',
  })
}

/** 라이브 캐릭터를 새 문서로 교체한다(라이브 핸들러의 불변 `register` 관례). */
function setLiveTimers(f: Fixture, timers: Partial<Character>): void {
  const live = f.bundle.liveRegistry.get(CHARACTER_ID)
  if (live === undefined) throw new Error('live entry missing')
  f.bundle.liveRegistry.register({ ...live, character: { ...live.character, ...timers } })
}

function liveCharacter(f: Fixture): Character {
  const live = f.bundle.liveRegistry.get(CHARACTER_ID)
  if (live === undefined) throw new Error('live entry missing')
  return live.character
}

/** 저장·재진입 시나리오의 세션 중 타이머 — 버프·poison(interval)·무기한 blind·은신. */
const SESSION_TIMERS: Partial<Character> = {
  buffs: { [BUFF_SPELL]: { until: 1030 } },
  statusEffects: {
    poison: { until: 1020, interval: 5 },
    blind: { until: INDEFINITE_UNTIL },
  },
  hidden: { until: 1300 },
}

function seedCharacter(overrides: Partial<Character> = {}): Character {
  return makeCharacter({
    _id: CHARACTER_ID,
    accountId: ACCOUNT_ID,
    currentRoom: ROOM_ID,
    ...overrides,
  })
}

describe('createLiveWorldWiring — 오프라인 경과 영속 타이머 보정(#250)', () => {
  it('종료 스냅샷이 lastSeenTick을 찍고, 오프라인 500틱 뒤 재진입하면 until이 500만큼 밀린다(센티널 불변)', async () => {
    const f = makeFixture(seedCharacter())
    f.setTick(1000)
    await enter(f)
    setLiveTimers(f, SESSION_TIMERS)

    endSession(f)

    expect(f.bundle.liveRegistry.get(CHARACTER_ID)).toBeUndefined()
    const saved = f.store.get(CHARACTER_ID)
    expect(saved?.lastSeenTick).toBe(1000)
    expect(saved?.status).toBe('active')

    f.setTick(1500)
    await enter(f)

    const live = liveCharacter(f)
    expect(live.buffs?.[BUFF_SPELL]?.until).toBe(1530)
    expect(live.statusEffects?.poison).toEqual({ until: 1520, interval: 5 })
    expect(live.hidden).toEqual({ until: 1800 })
    expect(live.statusEffects?.blind?.until).toBe(INDEFINITE_UNTIL)
    // 라이브 (until, lastSeenTick) 짝이 진입 시점부터 일관된다 — 밀린 until과 함께 now를 든다.
    expect(live.lastSeenTick).toBe(1500)
  })

  it('lastSeenTick이 없는 기존 문서는 재진입해도 until을 옮기지 않는다(G5)', async () => {
    const legacy = seedCharacter({
      buffs: { [BUFF_SPELL]: { until: 30 } },
      statusEffects: { poison: { until: 20, interval: 5 } },
      hidden: { until: 40 },
    })
    expect(legacy.lastSeenTick).toBeUndefined()
    const f = makeFixture(legacy)
    f.setTick(1500)

    await enter(f)

    const live = liveCharacter(f)
    expect(live.buffs?.[BUFF_SPELL]?.until).toBe(30)
    expect(live.statusEffects?.poison).toEqual({ until: 20, interval: 5 })
    expect(live.hidden).toEqual({ until: 40 })
    // 보정은 없지만 라이브 lastSeenTick은 진입 시점 now로 맞춘다.
    expect(live.lastSeenTick).toBe(1500)
  })

  it.each([
    ['delta 0(같은 틱 재진입)', 2000],
    ['delta 음수(시계 역행)', 1900],
  ])('%s이면 until을 옮기지 않는다(D5)', async (_label, reenterTick) => {
    const f = makeFixture(seedCharacter())
    f.setTick(2000)
    await enter(f)
    setLiveTimers(f, {
      buffs: { [BUFF_SPELL]: { until: 2030 } },
      statusEffects: { poison: { until: 2020, interval: 5 } },
      hidden: { until: 2300 },
    })
    endSession(f)
    expect(f.store.get(CHARACTER_ID)?.lastSeenTick).toBe(2000)

    f.setTick(reenterTick)
    await enter(f)

    const live = liveCharacter(f)
    expect(live.buffs?.[BUFF_SPELL]?.until).toBe(2030)
    expect(live.statusEffects?.poison).toEqual({ until: 2020, interval: 5 })
    expect(live.hidden).toEqual({ until: 2300 })
    expect(live.lastSeenTick).toBe(reenterTick)
  })

  it('flush 전 재진입은 저장 문서가 아니라 pending 스냅샷의 (until, lastSeenTick) 짝으로 보정한다(§3.1·§3.3)', async () => {
    // 저장 문서는 다른 짝(until 500, lastSeenTick 400)을 든다 — 이 짝으로 보정하면 until이 1600이 된다.
    const f = makeFixture(
      seedCharacter({ buffs: { [BUFF_SPELL]: { until: 500 } }, lastSeenTick: 400 }),
      'pending',
    )
    f.setTick(1000)
    await enter(f)
    // 진입 자체도 저장 짝으로 보정된다(500 + (1000 - 400) = 1100) — 세션 중 값으로 덮어 pending 짝을 만든다.
    expect(liveCharacter(f).buffs?.[BUFF_SPELL]?.until).toBe(1100)
    expect(liveCharacter(f).lastSeenTick).toBe(1000)
    setLiveTimers(f, { buffs: { [BUFF_SPELL]: { until: 1030 } } })
    endSession(f)
    expect(f.store.get(CHARACTER_ID)?.lastSeenTick).toBe(400)
    expect(f.pending.get(CHARACTER_ID)).toMatchObject({
      lastSeenTick: 1000,
      buffs: { [BUFF_SPELL]: { until: 1030 } },
    })

    f.setTick(1500)
    await enter(f)

    expect(liveCharacter(f).buffs?.[BUFF_SPELL]?.until).toBe(1530)
    expect(liveCharacter(f).lastSeenTick).toBe(1500)
  })

  it('release 없는 grace 재접속(레지스트리 엔트리 유지)은 틱이 올라도 until을 옮기지 않는다(D10)', async () => {
    const f = makeFixture(seedCharacter({ lastSeenTick: 1000 }))
    f.setTick(1000)
    await enter(f)
    setLiveTimers(f, SESSION_TIMERS)
    const before = f.bundle.liveRegistry.get(CHARACTER_ID)

    f.setTick(1500)
    await enter(f)

    expect(f.bundle.liveRegistry.get(CHARACTER_ID)).toBe(before)
    const live = liveCharacter(f)
    expect(live.buffs?.[BUFF_SPELL]?.until).toBe(1030)
    expect(live.statusEffects?.poison).toEqual({ until: 1020, interval: 5 })
    expect(live.hidden).toEqual({ until: 1300 })
  })
})
