import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest'
import { type Character, type ObjectInstance } from 'shared'
import type { RoomNode } from 'shared'
import { createLiveCharacterRegistry, type LiveCharacter } from './liveCharacterRegistry.js'
import {
  createLiveCharacterEntry,
  DEFAULT_START_ROOM,
  type LiveCharacterEntryDeps,
} from './liveCharacterEntry.js'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { insertAllByInventoryOrder, insertByInventoryOrder } from '../items/inventoryOrder.js'

/**
 * liveCharacterEntry — hydrate(로드) / place(방 배치) / release(퇴장) 코어.
 *
 * hydrate는 부수효과 없는 로드(D-G 2)이고 place/release가 동기 배치·퇴장을 담당한다.
 * 재접속은 재로드하지 않는다(D-G 1) — 등록된 엔트리를 그대로 돌려줘 미영속 currentRoom을
 * 덮어쓰지 않는다. release의 occupants.delete는 onRoomLeft보다 반드시 선행한다(tryMove 미러).
 */
function makeCharacter(id: string, currentRoom = 1): Character {
  return {
    _id: id,
    name: '테스토스',
    class: 4,
    race: 1,
    stats: [16, 18, 12, 10, 14],
    gold: 100,
    currentRoom,
    hpCurrent: 42,
    mpCurrent: 15,
    level: 7,
    experience: 0,
    spells: new Array<number>(16).fill(0),
    realm: [0, 0, 0, 0],
    schemaVersion: 2,
    accountId: 'acct-1',
    status: 'active',
    alignment: 1,
    dailyUses: { fullHeal: { cur: 10, lastReset: 0 } },
  }
}

/** 테스트용 유효 ObjectInstance 팩토리 — objectSchema shape를 정확히 만족한다. */
function makeObject(id: string, overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({ _id: id, type: 3, ...overrides })
}

function makeRoom(roomId: number): RoomNode {
  return {
    roomId,
    name: `방-${roomId}`,
    shortDesc: '',
    longDesc: '',
    exits: [],
    items: [],
    flags: [],
    occupants: new Set<string>(),
    creatures: [],
    permMon: [],
    random: [],
    traffic: 0,
  }
}

type Harness = {
  deps: LiveCharacterEntryDeps
  findById: Mock<(id: string) => Promise<Character | null>>
  hydrateInventory: ReturnType<typeof vi.fn>
  onRoomEntered: ReturnType<typeof vi.fn>
  onRoomLeft: ReturnType<typeof vi.fn>
  broadcastJoin: ReturnType<typeof vi.fn>
  broadcastLeave: ReturnType<typeof vi.fn>
  warn: ReturnType<typeof vi.fn>
  error: ReturnType<typeof vi.fn>
  peekPendingCharacter: ReturnType<typeof vi.fn>
  peekPendingObjects: Mock<() => ReadonlyArray<unknown>>
  whenUnfenced: Mock<(characterId: string) => Promise<void>>
  now: Mock<() => number>
  shiftTimers: Mock<(character: Character, delta: number) => Character>
  rooms: Map<number, RoomNode>
  registry: ReturnType<typeof createLiveCharacterRegistry>
}

function makeHarness(character: Character | null, inventory: ObjectInstance[] = []): Harness {
  const registry = createLiveCharacterRegistry()
  const rooms = new Map<number, RoomNode>()
  rooms.set(DEFAULT_START_ROOM, makeRoom(DEFAULT_START_ROOM))
  if (character !== null) rooms.set(character.currentRoom, makeRoom(character.currentRoom))

  const findById = vi.fn((_id: string) => Promise.resolve(character))
  // 조회마다 새 배열을 돌려준다(저장소 계약 미러) — 참조 동일성이 아니라 내용·순서로 단언하게 만든다.
  const hydrateInventory = vi.fn((_id: string) => Promise.resolve([...inventory]))
  const onRoomEntered = vi.fn()
  const onRoomLeft = vi.fn()
  const broadcastJoin = vi.fn()
  const broadcastLeave = vi.fn()
  const warn = vi.fn()
  const error = vi.fn()
  // 기본값은 "미영속 스냅샷 없음" — 기존 케이스의 의미를 바꾸지 않는다(#8.12 회귀 없음).
  const peekPendingCharacter = vi.fn((_id: string): unknown => undefined)
  // 기본값은 "미영속 objects 없음" — 저장소 인벤이 그대로 실린다.
  const peekPendingObjects = vi.fn((): ReadonlyArray<unknown> => [])
  // 기본값은 "fence 없음" — 즉시 resolve해 기존 케이스의 의미를 바꾸지 않는다.
  const whenUnfenced = vi.fn((_id: string): Promise<void> => Promise.resolve())
  // 기본값은 "틱 0 · 무보정(identity)" — lastSeenTick이 없는 기존 케이스의 의미를 바꾸지 않는다.
  const now = vi.fn((): number => 0)
  const shiftTimers = vi.fn((c: Character, _delta: number): Character => c)

  const deps: LiveCharacterEntryDeps = {
    characterRepo: { findById, hydrateInventory },
    liveRegistry: registry,
    resolveRoom: (roomId: number) => rooms.get(roomId),
    onRoomEntered,
    onRoomLeft,
    broadcastJoin,
    broadcastLeave,
    peekPendingCharacter,
    peekPendingObjects,
    whenUnfenced,
    now,
    shiftTimers,
    logger: { warn, error },
  }
  return {
    deps,
    findById,
    hydrateInventory,
    onRoomEntered,
    onRoomLeft,
    broadcastJoin,
    broadcastLeave,
    warn,
    error,
    peekPendingCharacter,
    peekPendingObjects,
    whenUnfenced,
    now,
    shiftTimers,
    rooms,
    registry,
  }
}

describe('createLiveCharacterEntry', () => {
  let h: Harness

  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('hydrate', () => {
    it('사전 등록된 엔트리는 findById 호출 없이 동일 참조를 반환한다(D-G 1)', async () => {
      const character = makeCharacter('char-1')
      h = makeHarness(character)
      const live: LiveCharacter = { character, inventory: [] }
      h.registry.register(live)

      const entry = createLiveCharacterEntry(h.deps)
      const result = await entry.hydrate('char-1')

      expect(h.findById).toHaveBeenCalledTimes(0)
      expect(result).toBe(live)
    })

    it('미등록이면 findById 1회 호출, 레지스트리·occupants는 불변이다(부수효과 없음, D-G 2)', async () => {
      const character = makeCharacter('char-1', 5)
      h = makeHarness(character)
      const room = h.rooms.get(5)!

      const entry = createLiveCharacterEntry(h.deps)
      const result = await entry.hydrate('char-1')

      expect(h.findById).toHaveBeenCalledTimes(1)
      expect(result.character._id).toBe('char-1')
      expect(h.registry.has('char-1')).toBe(false)
      expect(room.occupants.size).toBe(0)
      expect(h.onRoomEntered).not.toHaveBeenCalled()
    })

    it('미등록 characterId 로드 결과가 null이면 명확한 에러를 던진다', async () => {
      h = makeHarness(null)
      const entry = createLiveCharacterEntry(h.deps)
      await expect(entry.hydrate('missing')).rejects.toThrow(/missing/)
    })

    it('currentRoom이 orphan이면 DEFAULT_START_ROOM으로 교정하고 warn을 1회 호출한다', async () => {
      const character = makeCharacter('char-1', 9999) // resolveRoom가 undefined 반환
      h = makeHarness(character)
      // orphan 방을 실제로 미해석으로 만든다(생성자에서 9999 방을 넣었으므로 제거).
      h.rooms.delete(9999)

      const entry = createLiveCharacterEntry(h.deps)
      const result = await entry.hydrate('char-1')

      expect(result.character.currentRoom).toBe(DEFAULT_START_ROOM)
      expect(h.warn).toHaveBeenCalledTimes(1)
      // 교정된 엔트리는 즉시 배치 가능해야 한다(fallback 방은 그래프에 해석됨 — invariant 5 end-to-end).
      expect(() => entry.place(result)).not.toThrow()
    })
  })

  /**
   * 금화 fence 대기 — 재진입 hydrate는 레지스트리 조기 반환 뒤, 동기 선형화 구간(pending peek) **전에**
   * `whenUnfenced`를 기다린다. 은행 트랜잭션이 커밋한 금화를 fence 해제 뒤의 pending·저장소에서 읽기 위해서다.
   */
  describe('hydrate 금화 fence 대기', () => {
    function deferred(): { promise: Promise<void>; resolve: () => void } {
      let resolve!: () => void
      const promise = new Promise<void>((r) => {
        resolve = r
      })
      return { promise, resolve }
    }

    it('fence 대기 중에는 peek·findById를 부르지 않고 해제 뒤에만 부른다', async () => {
      const character = makeCharacter('char-1')
      h = makeHarness(character)
      const gate = deferred()
      h.whenUnfenced.mockImplementation(() => gate.promise)

      const entry = createLiveCharacterEntry(h.deps)
      let settled = false
      const pendingHydrate = entry.hydrate('char-1').then((r) => {
        settled = true
        return r
      })
      // 마이크로태스크를 충분히 비워도 대기 중이어야 한다.
      for (let i = 0; i < 10; i++) await Promise.resolve()

      expect(h.whenUnfenced).toHaveBeenCalledTimes(1)
      expect(h.whenUnfenced).toHaveBeenCalledWith('char-1')
      expect(h.peekPendingCharacter).not.toHaveBeenCalled()
      expect(h.peekPendingObjects).not.toHaveBeenCalled()
      expect(h.findById).not.toHaveBeenCalled()
      expect(settled).toBe(false)

      gate.resolve()
      const result = await pendingHydrate

      expect(h.peekPendingCharacter).toHaveBeenCalledWith('char-1')
      expect(h.peekPendingObjects).toHaveBeenCalledTimes(1)
      expect(h.findById).toHaveBeenCalledWith('char-1')
      expect(result.character._id).toBe('char-1')
      // 순서: fence 대기 → peek → findById.
      const waitOrder = h.whenUnfenced.mock.invocationCallOrder[0]!
      const peekOrder = h.peekPendingCharacter.mock.invocationCallOrder[0]!
      const findOrder = h.findById.mock.invocationCallOrder[0]!
      expect(waitOrder).toBeLessThan(peekOrder)
      expect(peekOrder).toBeLessThan(findOrder)
    })

    it('레지스트리 엔트리가 있으면 whenUnfenced를 부르지 않는다(grace 재접속은 대기 대상 아님)', async () => {
      const character = makeCharacter('char-1')
      h = makeHarness(character)
      const live: LiveCharacter = { character, inventory: [] }
      h.registry.register(live)

      const entry = createLiveCharacterEntry(h.deps)
      const result = await entry.hydrate('char-1')

      expect(result).toBe(live)
      expect(h.whenUnfenced).not.toHaveBeenCalled()
      expect(h.findById).not.toHaveBeenCalled()
    })

    it('대기 중 다른 경로로 등록되면 그 엔트리를 반환하고 peek·findById를 부르지 않는다(D-G 1)', async () => {
      const character = makeCharacter('char-1')
      h = makeHarness(character)
      const gate = deferred()
      h.whenUnfenced.mockImplementation(() => gate.promise)

      const entry = createLiveCharacterEntry(h.deps)
      const pendingHydrate = entry.hydrate('char-1')
      await Promise.resolve()

      const registered: LiveCharacter = { character: { ...character, gold: 777 }, inventory: [] }
      h.registry.register(registered)
      gate.resolve()

      const result = await pendingHydrate
      expect(result).toBe(registered)
      expect(h.peekPendingCharacter).not.toHaveBeenCalled()
      expect(h.findById).not.toHaveBeenCalled()
      expect(h.hydrateInventory).not.toHaveBeenCalled()
    })
  })

  /**
   * 오프라인 타이머 보정(#250, D3·D5·D10) — 저장소에서 새로 읽는 hydrate만 overlay 뒤
   * `delta = now - lastSeenTick > 0`일 때 주입된 `shiftTimers`로 타이머를 민다.
   */
  describe('hydrate 오프라인 타이머 보정', () => {
    /** 보정 결과임을 식별할 수 있도록 gold를 바꾼 새 캐릭터를 돌려주는 shift 대역. */
    function markShifted(c: Character, delta: number): Character {
      return { ...c, gold: c.gold + delta * 1000 }
    }

    it('lastSeenTick 100, now 130이면 shiftTimers(character, 30)을 1회 호출하고 그 반환값을 싣는다', async () => {
      const character: Character = { ...makeCharacter('char-1', 5), lastSeenTick: 100 }
      h = makeHarness(character)
      h.now.mockReturnValue(130)
      h.shiftTimers.mockImplementation(markShifted)

      const entry = createLiveCharacterEntry(h.deps)
      const result = await entry.hydrate('char-1')

      expect(h.shiftTimers).toHaveBeenCalledTimes(1)
      expect(h.shiftTimers).toHaveBeenCalledWith(character, 30)
      // 보정 결과 위에 lastSeenTick만 now로 맞춘 캐릭터다(§3.3 — 라이브 짝 일관성).
      expect(result.character).toEqual({
        ...h.shiftTimers.mock.results[0]?.value,
        lastSeenTick: 130,
      })
      expect(result.character.gold).toBe(100 + 30_000)
    })

    it('delta는 now - lastSeenTick 차이 그대로 넘긴다(최소 양수 1틱)', async () => {
      const character: Character = { ...makeCharacter('char-1', 5), lastSeenTick: 1_765_000_000 }
      h = makeHarness(character)
      h.now.mockReturnValue(1_765_000_001)

      const entry = createLiveCharacterEntry(h.deps)
      await entry.hydrate('char-1')

      expect(h.shiftTimers).toHaveBeenCalledTimes(1)
      expect(h.shiftTimers.mock.calls[0]?.[1]).toBe(1)
    })

    it.each([
      ['보정함(delta > 0)', 100, 130],
      ['lastSeenTick 부재', undefined, 130],
      ['delta === 0', 130, 130],
      ['delta < 0', 200, 130],
    ])(
      '저장소에서 새로 읽으면 %s 여부와 관계없이 lastSeenTick을 now로 맞추고 now는 1회만 읽는다',
      async (_label, lastSeenTick, nowTick) => {
        const base = makeCharacter('char-1', 5)
        const character: Character = lastSeenTick === undefined ? base : { ...base, lastSeenTick }
        h = makeHarness(character)
        h.now.mockReturnValue(nowTick)

        const entry = createLiveCharacterEntry(h.deps)
        const result = await entry.hydrate('char-1')

        expect(result.character.lastSeenTick).toBe(nowTick)
        expect(h.now).toHaveBeenCalledTimes(1)
      },
    )

    it('lastSeenTick이 없으면 shiftTimers를 호출하지 않고 문서를 그대로 싣는다(G5)', async () => {
      const character = makeCharacter('char-1', 5)
      h = makeHarness(character)
      h.now.mockReturnValue(1_765_000_000)

      const entry = createLiveCharacterEntry(h.deps)
      const result = await entry.hydrate('char-1')

      expect(h.shiftTimers).not.toHaveBeenCalled()
      expect(result.character).toEqual({ ...character, lastSeenTick: 1_765_000_000 })
    })

    it('delta === 0이면 shiftTimers를 호출하지 않는다(D5)', async () => {
      const character: Character = { ...makeCharacter('char-1', 5), lastSeenTick: 200 }
      h = makeHarness(character)
      h.now.mockReturnValue(200)

      const entry = createLiveCharacterEntry(h.deps)
      const result = await entry.hydrate('char-1')

      expect(h.shiftTimers).not.toHaveBeenCalled()
      expect(result.character).toEqual(character)
    })

    it('delta < 0(now < lastSeenTick, 시계 역행)이면 shiftTimers를 호출하지 않는다(D5)', async () => {
      const character: Character = { ...makeCharacter('char-1', 5), lastSeenTick: 200 }
      h = makeHarness(character)
      h.now.mockReturnValue(150)

      const entry = createLiveCharacterEntry(h.deps)
      const result = await entry.hydrate('char-1')

      expect(h.shiftTimers).not.toHaveBeenCalled()
      expect(result.character).toEqual({ ...character, lastSeenTick: 150 })
    })

    it('레지스트리 hit 재접속은 now·shiftTimers 모두 호출하지 않는다(D10·D-G 1)', async () => {
      const character: Character = { ...makeCharacter('char-1', 5), lastSeenTick: 100 }
      h = makeHarness(character)
      h.now.mockReturnValue(130)
      const live: LiveCharacter = { character, inventory: [] }
      h.registry.register(live)

      const entry = createLiveCharacterEntry(h.deps)
      const result = await entry.hydrate('char-1')

      expect(result).toBe(live)
      expect(h.now).not.toHaveBeenCalled()
      expect(h.shiftTimers).not.toHaveBeenCalled()
    })

    it('pending 스냅샷의 lastSeenTick이 저장소 값과 다르면 pending 값으로 delta를 계산한다(overlay 뒤 보정)', async () => {
      const character: Character = { ...makeCharacter('char-1', 5), lastSeenTick: 100 }
      h = makeHarness(character)
      h.peekPendingCharacter.mockReturnValue({ lastSeenTick: 120, gold: 7 })
      h.now.mockReturnValue(130)

      const entry = createLiveCharacterEntry(h.deps)
      await entry.hydrate('char-1')

      expect(h.shiftTimers).toHaveBeenCalledTimes(1)
      const [shiftedInput, delta] = h.shiftTimers.mock.calls[0] ?? []
      expect(delta).toBe(10)
      // overlay가 얹힌 캐릭터를 받는다 — pending gold가 반영돼 있어야 한다.
      expect(shiftedInput?.gold).toBe(7)
      expect(shiftedInput?.lastSeenTick).toBe(120)
    })

    it('orphan currentRoom 폴백도 보정된 캐릭터에 DEFAULT_START_ROOM을 얹어 반환한다', async () => {
      const character: Character = { ...makeCharacter('char-1', 9999), lastSeenTick: 100 }
      h = makeHarness(character)
      h.rooms.delete(9999)
      h.now.mockReturnValue(130)
      h.shiftTimers.mockImplementation(markShifted)

      const entry = createLiveCharacterEntry(h.deps)
      const result = await entry.hydrate('char-1')

      expect(h.shiftTimers).toHaveBeenCalledTimes(1)
      expect(result.character.currentRoom).toBe(DEFAULT_START_ROOM)
      expect(result.character.gold).toBe(100 + 30_000)
      expect(result.character.lastSeenTick).toBe(130)
      expect(h.warn).toHaveBeenCalledTimes(1)
    })

    it('보정 결과를 입력 캐릭터에 덮어쓰지 않는다(저장소 문서 불변)', async () => {
      const character: Character = { ...makeCharacter('char-1', 5), lastSeenTick: 100 }
      const before = structuredClone(character)
      h = makeHarness(character)
      h.now.mockReturnValue(130)
      h.shiftTimers.mockImplementation(markShifted)

      const entry = createLiveCharacterEntry(h.deps)
      await entry.hydrate('char-1')

      expect(character).toEqual(before)
    })
  })

  /**
   * 인벤토리 로드(T3.3) — hydrate의 세 반환 지점 각각에 대한 계약.
   *
   * 정상 경로·orphan 폴백은 `hydrateInventory` 결과를 싣고, 조기 반환(등록 엔트리)은 기존 인벤을
   * 보존하며 저장소를 다시 치지 않는다. 후자를 재로드하면 재접속마다 인벤이 디스크 스냅샷으로
   * 되돌아가 미영속 라이브 변경(연마로 소모된 비법서 등)이 되살아난다.
   */
  describe('hydrate 인벤토리 로드', () => {
    it('정상 경로는 hydrateInventory 결과를 순서대로 싣는다', async () => {
      const character = makeCharacter('char-1', 5)
      h = makeHarness(character, [makeObject('obj-a'), makeObject('obj-b')])

      const entry = createLiveCharacterEntry(h.deps)
      const result = await entry.hydrate('char-1')

      expect(result.inventory.map((o) => o._id)).toEqual(['obj-a', 'obj-b'])
      expect(h.hydrateInventory).toHaveBeenCalledWith('char-1')
    })

    it('orphan 폴백 경로도 인벤토리를 싣는다(방 교정이 인벤 로드를 건너뛰지 않는다)', async () => {
      const character = makeCharacter('char-1', 9999)
      h = makeHarness(character, [makeObject('obj-a')])
      h.rooms.delete(9999)

      const entry = createLiveCharacterEntry(h.deps)
      const result = await entry.hydrate('char-1')

      expect(result.character.currentRoom).toBe(DEFAULT_START_ROOM)
      expect(result.inventory.map((o) => o._id)).toEqual(['obj-a'])
    })

    it('조기 반환(등록 엔트리)은 기존 인벤을 유지하고 hydrateInventory를 호출하지 않는다', async () => {
      const character = makeCharacter('char-1')
      // 저장소가 다른 내용을 갖고 있어도 조기 반환은 그것을 읽지 않아야 한다(비-vacuous).
      h = makeHarness(character, [makeObject('obj-disk')])
      const liveInventory = [makeObject('obj-live')]
      h.registry.register({ character, inventory: liveInventory })

      const entry = createLiveCharacterEntry(h.deps)
      const result = await entry.hydrate('char-1')

      expect(h.hydrateInventory).toHaveBeenCalledTimes(0)
      expect(result.inventory).toBe(liveInventory)
    })

    it('1회 hydrate에서 hydrateInventory 호출은 정확히 1회다(OQ3 왕복 상한 — N+1 차단)', async () => {
      const character = makeCharacter('char-1', 5)
      h = makeHarness(character, [makeObject('obj-a'), makeObject('obj-b'), makeObject('obj-c')])

      const entry = createLiveCharacterEntry(h.deps)
      await entry.hydrate('char-1')

      expect(h.hydrateInventory).toHaveBeenCalledTimes(1)
    })

    it('재접속(D-G 1)은 인벤을 두 벌 만들지 않고 기존 참조를 유지한다', async () => {
      const character = makeCharacter('char-1', 5)
      h = makeHarness(character, [makeObject('obj-a')])
      const entry = createLiveCharacterEntry(h.deps)

      const first = await entry.hydrate('char-1')
      entry.place(first) // 레지스트리 등록 — 이후 hydrate는 조기 반환 경로로 들어간다
      const second = await entry.hydrate('char-1')

      expect(second).toBe(first)
      expect(second.inventory).toBe(first.inventory)
      expect(second.inventory).toHaveLength(1)
      expect(h.hydrateInventory).toHaveBeenCalledTimes(1)
    })
  })

  /**
   * 미영속 objects overlay(D15) — 엔트리 해제 뒤 flush 전 재진입이 아직 쓰이지 않은 인벤 변경(줍기
   * upsert·연마 툼스톤)을 디스크 스냅샷으로 가리지 않는지. 규칙 자체는 overlayPendingObjects.test.ts가 덮는다.
   */
  describe('hydrate pending objects overlay (D15)', () => {
    it('peekPendingObjects를 findById await 전에 동기로 호출한다(캐릭터 pending과 같은 선형화 지점)', async () => {
      const character = makeCharacter('char-1', 5)
      h = makeHarness(character)

      const calls: string[] = []
      let openGate!: () => void
      const gate = new Promise<void>((resolve) => {
        openGate = resolve
      })
      h.peekPendingCharacter.mockImplementation((_id: string) => {
        calls.push('peekCharacter')
        return undefined
      })
      h.peekPendingObjects.mockImplementation(() => {
        calls.push('peekObjects')
        return []
      })
      h.findById.mockImplementation(async (_id: string) => {
        calls.push('findById')
        await gate
        return character
      })

      const entry = createLiveCharacterEntry(h.deps)
      const pending = entry.hydrate('char-1')
      await Promise.resolve()
      expect(calls).toEqual(['peekCharacter', 'peekObjects', 'findById'])

      openGate()
      await pending
      expect(h.peekPendingObjects).toHaveBeenCalledTimes(1)
    })

    it('pending 문서·툼스톤을 저장소 인벤에 겹치고 이름 순서로 정렬한다', async () => {
      const character = makeCharacter('char-1', 5)
      // 저장소는 _id 오름차순으로 오지만 이름 순서(검 < 책)는 그와 다르다.
      h = makeHarness(character, [makeObject('obj-a'), makeObject('obj-c', { name: '검' })])
      const picked = makeObject('obj-b', { name: '책' })
      h.peekPendingObjects.mockReturnValue([{ _id: 'obj-a', deleted: true }, picked])

      const entry = createLiveCharacterEntry(h.deps)
      const result = await entry.hydrate('char-1')

      expect(result.inventory.map((o) => o._id)).toEqual(['obj-c', 'obj-b'])
      expect(h.error).not.toHaveBeenCalled()
    })

    it('같은 문서 집합을 라이브 삽입으로 만든 순서와 진입 정렬 순서가 같다(재접속 전후 서수 동일)', async () => {
      // 이름·adjustment·_id 동률이 모두 섞인 집합. 저장소는 _id 오름차순으로 돌려준다.
      const docs = [
        makeObject('a', { name: '책' }),
        makeObject('b', { name: '검', adjustment: 2 }),
        makeObject('c', { name: '가방' }),
        makeObject('d', { name: '검', adjustment: 1 }),
        makeObject('e', { name: '검', adjustment: 1 }),
        makeObject('f', { name: '劍' }),
      ]
      // 라이브: 일부를 지닌 채 나머지를 줍기 순서(역순)대로 하나씩 삽입한다.
      const live = [docs[4]!, docs[2]!, docs[0]!, docs[5]!, docs[3]!, docs[1]!].reduce<ObjectInstance[]>(
        (inventory, doc) => insertByInventoryOrder(inventory, doc).inventory,
        [],
      )
      expect(insertAllByInventoryOrder([], docs).inventory).toEqual(live)

      h = makeHarness(makeCharacter('char-1', 5), docs)
      const entry = createLiveCharacterEntry(h.deps)
      const result = await entry.hydrate('char-1')

      expect(result.inventory.map((o) => o._id)).toEqual(live.map((o) => o._id))
      expect(result.inventory.map((o) => o._id)).toEqual(['c', 'd', 'e', 'b', 'a', 'f'])
    })

    it('orphan 폴백 경로도 겹친 인벤을 싣는다', async () => {
      const character = makeCharacter('char-1', 9999)
      h = makeHarness(character, [makeObject('obj-a')])
      h.rooms.delete(9999)
      h.peekPendingObjects.mockReturnValue([{ _id: 'obj-a', deleted: true }])

      const entry = createLiveCharacterEntry(h.deps)
      const result = await entry.hydrate('char-1')

      expect(result.character.currentRoom).toBe(DEFAULT_START_ROOM)
      expect(result.inventory).toEqual([])
    })

    it('손상 pending 스냅샷 1건은 error 후 건너뛰고 진입은 성공한다', async () => {
      const character = makeCharacter('char-1', 5)
      h = makeHarness(character, [makeObject('obj-a')])
      h.peekPendingObjects.mockReturnValue([{ _id: 'bad', junk: true }])

      const entry = createLiveCharacterEntry(h.deps)
      const result = await entry.hydrate('char-1')

      expect(result.inventory.map((o) => o._id)).toEqual(['obj-a'])
      expect(h.error).toHaveBeenCalledTimes(1)
    })

    it('등록된 엔트리 조기 반환은 peekPendingObjects를 호출하지 않는다(D-G 1 보존)', async () => {
      const character = makeCharacter('char-1')
      h = makeHarness(character)
      h.registry.register({ character, inventory: [] })

      const entry = createLiveCharacterEntry(h.deps)
      await entry.hydrate('char-1')

      expect(h.peekPendingObjects).not.toHaveBeenCalled()
    })
  })

  /**
   * pending 스냅샷 overlay(#124) — 재진입 hydrate가 write-behind 미영속 진행도를 잃지 않는지.
   *
   * 계약 순서는 peekPending(동기 선형화 지점) → findById → characterPatchSchema 검증 → overlay →
   * 인벤 로드 → orphan 폴백이다. 검증 실패는 error 1건 후 저장소 문서로 폴백하고 throw하지 않는다.
   */
  describe('hydrate pending overlay (#124)', () => {
    it('peekPending을 findById보다 먼저 호출한다(§8.5 선형화 지점)', async () => {
      const character = makeCharacter('char-1', 5)
      h = makeHarness(character)

      const calls: string[] = []
      let openGate!: () => void
      const gate = new Promise<void>((resolve) => {
        openGate = resolve
      })
      h.peekPendingCharacter.mockImplementation((_id: string) => {
        calls.push('peek')
        return undefined
      })
      h.findById.mockImplementation(async (_id: string) => {
        calls.push('findById')
        await gate
        return character
      })

      const entry = createLiveCharacterEntry(h.deps)
      const pending = entry.hydrate('char-1')
      // findById가 게이트에 걸린 시점에도 peek은 이미 끝나 있어야 한다(동기 선행).
      await Promise.resolve()
      expect(calls).toEqual(['peek', 'findById'])

      openGate()
      await pending
      expect(calls).toEqual(['peek', 'findById'])
    })

    it('검증 실패 스냅샷은 error 1건 후 저장소 문서로 폴백한다(§8.9 — throw 없음)', async () => {
      const character = makeCharacter('char-1', 5)
      h = makeHarness(character)
      // gold가 숫자가 아니라 characterPatchSchema.safeParse가 실패한다.
      h.peekPendingCharacter.mockReturnValue({ gold: '많음' })

      const entry = createLiveCharacterEntry(h.deps)
      const result = await entry.hydrate('char-1')

      // 하네스 기본 now(0)가 lastSeenTick으로 찍힌다.
      expect(result.character).toEqual({ ...character, lastSeenTick: 0 })
      expect(h.error).toHaveBeenCalledTimes(1)
      expect(h.warn).not.toHaveBeenCalled()
    })

    it('정상 전체 스냅샷을 저장소 문서 위에 덮는다(§8.10 케이스 1 — _id는 요청 id 유지)', async () => {
      const character = makeCharacter('char-1', 5)
      h = makeHarness(character)
      h.peekPendingCharacter.mockReturnValue({
        _id: 'char-1',
        gold: 999,
        level: 9,
        experience: 4242,
      })

      const entry = createLiveCharacterEntry(h.deps)
      const result = await entry.hydrate('char-1')

      expect(result.character._id).toBe('char-1')
      expect(result.character.gold).toBe(999)
      expect(result.character.level).toBe(9)
      expect(result.character.experience).toBe(4242)
      // overlay되지 않은 필드는 저장소 값을 유지한다.
      expect(result.character.name).toBe(character.name)
      expect(h.error).not.toHaveBeenCalled()
    })

    it('스냅샷의 _id가 요청 characterId와 달라도 _id는 바뀌지 않는다(§8.10 케이스 2)', async () => {
      const character = makeCharacter('char-1', 5)
      h = makeHarness(character)
      h.peekPendingCharacter.mockReturnValue({ _id: 'char-999', gold: 777 })

      const entry = createLiveCharacterEntry(h.deps)
      const result = await entry.hydrate('char-1')

      expect(result.character._id).toBe('char-1')
      expect(result.character.gold).toBe(777)
    })

    it('pending 스냅샷 객체를 mutate하지 않는다(라이브 참조 오염 금지)', async () => {
      const character = makeCharacter('char-1', 5)
      h = makeHarness(character)
      const snapshot: Record<string, unknown> = { gold: 555 }
      h.peekPendingCharacter.mockReturnValue(snapshot)

      const entry = createLiveCharacterEntry(h.deps)
      const result = await entry.hydrate('char-1')

      expect(snapshot).toEqual({ gold: 555 })
      expect(result.character).not.toBe(snapshot)
    })

    /**
     * 중첩 컨테이너까지 참조가 끊겨야 한다.
     *
     * hydrate가 돌려주는 캐릭터는 in-place로 변이되는 라이브 객체다(전투·health-pulse가 hpCurrent를 직접
     * 바꾼다). 중첩 배열이 pending 스냅샷과 참조를 공유하면 그 라이브 변이가 곧 flush될 스냅샷을
     * 오염시킨다. 지금 이 성질은 safeParse가 배열·객체를 새로 만들어 주는 데서 나오므로, 검증을
     * `as Partial<Character>` 캐스트로 대체하는 "최적화"가 들어오면 여기서 잡힌다.
     */
    it('overlay 결과는 pending의 중첩 컨테이너와 참조를 공유하지 않는다', async () => {
      const character = makeCharacter('char-1', 5)
      h = makeHarness(character)
      const stats = [10, 11, 12, 13, 14]
      const spells = Array.from({ length: 16 }, () => 0)
      h.peekPendingCharacter.mockReturnValue({ stats, spells })

      const entry = createLiveCharacterEntry(h.deps)
      const result = await entry.hydrate('char-1')

      expect(result.character.stats).toEqual(stats)
      expect(result.character.stats).not.toBe(stats)
      expect(result.character.spells).not.toBe(spells)
    })

    /**
     * §M-1 — 값이 undefined인 키가 stored의 필수 필드를 지우지 않는다.
     *
     * zod의 .partial()은 키가 존재하면 값이 undefined여도 출력에 남긴다. 그대로 spread하면
     * 타입은 number인데 런타임 값이 undefined인 캐릭터가 라이브 레지스트리에 들어가고, 이후
     * 규칙이 NaN을 뿜으며 다음 flush가 그 undefined를 $set한다 — 전 구간이 조용한 실패다.
     */
    it('값이 undefined인 pending 키는 저장소 값을 덮지 않는다', async () => {
      const character = makeCharacter('char-1', 5)
      h = makeHarness(character)
      h.peekPendingCharacter.mockReturnValue({ gold: undefined, level: 9 })

      const entry = createLiveCharacterEntry(h.deps)
      const result = await entry.hydrate('char-1')

      expect(result.character.gold).toBe(character.gold)
      expect(result.character.gold).not.toBeUndefined()
      expect(result.character.level).toBe(9) // 정상 값은 그대로 overlay된다
    })

    /**
     * D3 회귀 — 끄기 값(null/false)은 "값 없음"이 아니라 **덮어써야 할 값**이다.
     *
     * 성격 플래그 갱신 함수는 끄기를 키 삭제 대신 null/false 대입으로 표현한다(flush가 `$set`만 쓰기
     * 때문). overlay 조건이 `!== undefined`가 아니라 `!= null`이나 truthy 검사로 느슨해지면, 저장된
     * 켜짐 값이 pending의 끄기를 이기고 재진입 시 은신·자동 도망·DM 투명·PvP 동의·패거리가 되살아난다.
     */
    it('pending의 끄기 값(null/false)이 저장된 켜짐 값을 덮는다(D3)', async () => {
      const character: Character = {
        ...makeCharacter('char-1', 5),
        hidden: { until: 100 },
        wimpy: { threshold: 5 },
        dmInvisible: true,
        chaos: true,
        family: { id: 3 },
      }
      h = makeHarness(character)
      h.peekPendingCharacter.mockReturnValue({
        hidden: null,
        wimpy: null,
        dmInvisible: false,
        chaos: false,
        family: null,
      })

      const entry = createLiveCharacterEntry(h.deps)
      const result = await entry.hydrate('char-1')

      expect(result.character.hidden).toBeNull()
      expect(result.character.wimpy).toBeNull()
      expect(result.character.dmInvisible).toBe(false)
      expect(result.character.chaos).toBe(false)
      expect(result.character.family).toBeNull()
      expect(h.error).not.toHaveBeenCalled()
    })

    it('pending이 없으면 저장소 문서를 그대로 쓴다(§8.12 회귀 없음)', async () => {
      const character = makeCharacter('char-1', 5)
      h = makeHarness(character, [makeObject('obj-a')])

      const entry = createLiveCharacterEntry(h.deps)
      const result = await entry.hydrate('char-1')

      expect(h.peekPendingCharacter).toHaveBeenCalledTimes(1)
      expect(h.peekPendingCharacter).toHaveBeenCalledWith('char-1')
      // 하네스 기본 now(0)가 lastSeenTick으로 찍힌다.
      expect(result.character).toEqual({ ...character, lastSeenTick: 0 })
      expect(result.inventory.map((o) => o._id)).toEqual(['obj-a'])
      expect(h.error).not.toHaveBeenCalled()
      expect(h.warn).not.toHaveBeenCalled()
    })

    it('overlay가 orphan 폴백보다 앞서 적용된다(pending의 유효 currentRoom을 잃지 않는다)', async () => {
      const character = makeCharacter('char-1', 9999)
      h = makeHarness(character)
      h.rooms.delete(9999) // 저장소 문서의 방은 orphan
      h.rooms.set(5, makeRoom(5)) // pending의 방은 유효
      h.peekPendingCharacter.mockReturnValue({ currentRoom: 5 })

      const entry = createLiveCharacterEntry(h.deps)
      const result = await entry.hydrate('char-1')

      expect(result.character.currentRoom).toBe(5)
      expect(h.warn).not.toHaveBeenCalled()
    })

    it('overlay 후에도 currentRoom이 orphan이면 DEFAULT_START_ROOM으로 폴백한다', async () => {
      const character = makeCharacter('char-1', 5)
      h = makeHarness(character)
      h.peekPendingCharacter.mockReturnValue({ currentRoom: 8888 })

      const entry = createLiveCharacterEntry(h.deps)
      const result = await entry.hydrate('char-1')

      expect(result.character.currentRoom).toBe(DEFAULT_START_ROOM)
      expect(h.warn).toHaveBeenCalledTimes(1)
    })

    it('등록된 엔트리 조기 반환은 peekPending·findById를 모두 호출하지 않는다(D-G 1 보존)', async () => {
      const character = makeCharacter('char-1')
      h = makeHarness(character)
      const live: LiveCharacter = { character, inventory: [] }
      h.registry.register(live)

      const entry = createLiveCharacterEntry(h.deps)
      const result = await entry.hydrate('char-1')

      expect(result).toBe(live)
      expect(h.peekPendingCharacter).toHaveBeenCalledTimes(0)
      expect(h.findById).toHaveBeenCalledTimes(0)
    })
  })

  // 주석 문자열(오라클 근거·추적 임계·이슈 번호)을 readFileSync로 단언하는 테스트는 두지 않는다 —
  // 동작이 아니라 산문을 검증해 표기를 다듬으면 깨지고, 반대로 주석만 남고 동작이 사라져도 통과한다.
  // 인벤 서수 순서 규칙과 남은 차이는 `docs/specs/name-matching.md`가 기록한다.

  describe('place', () => {
    it('occupants에 characterId를 추가하고 onRoomEntered를 add 이후에 호출한다(순서 계약)', () => {
      const character = makeCharacter('char-1', 5)
      h = makeHarness(character)
      const room = h.rooms.get(5)!
      const entry = createLiveCharacterEntry(h.deps)

      // onRoomEntered 호출 시점에 occupants에 이미 자신이 있음을 관측한다(add가 hook보다 선행).
      let presentAtHook = false
      h.onRoomEntered.mockImplementation(() => {
        presentAtHook = room.occupants.has('char-1')
      })

      entry.place({ character, inventory: [] })

      expect(room.occupants.has('char-1')).toBe(true)
      expect(h.onRoomEntered).toHaveBeenCalledTimes(1)
      expect(presentAtHook).toBe(true) // add가 hook보다 선행(tryMove:197-199 미러)
      expect(h.registry.has('char-1')).toBe(true)
    })

    it('같은 캐릭터를 다시 place해도 중복 추가·중복 훅 호출하지 않는다(재접속 멱등)', () => {
      const character = makeCharacter('char-1', 5)
      h = makeHarness(character)
      const room = h.rooms.get(5)!
      const entry = createLiveCharacterEntry(h.deps)

      entry.place({ character, inventory: [] })
      entry.place({ character, inventory: [] })

      expect(room.occupants.size).toBe(1)
      expect(h.onRoomEntered).toHaveBeenCalledTimes(1)
    })

    it('신규 추가 시 broadcastJoin을 entered 문맥으로 add 뒤·onRoomEntered 앞에 1회 호출한다', () => {
      const character = makeCharacter('char-1', 5)
      h = makeHarness(character)
      const room = h.rooms.get(5)!
      const entry = createLiveCharacterEntry(h.deps)

      const order: string[] = []
      let presentAtBroadcast = false
      let registeredAtBroadcast = false
      h.broadcastJoin.mockImplementation(() => {
        order.push('broadcastJoin')
        presentAtBroadcast = room.occupants.has('char-1')
        registeredAtBroadcast = h.registry.has('char-1')
      })
      h.onRoomEntered.mockImplementation(() => {
        order.push('onRoomEntered')
      })

      entry.place({ character, inventory: [] })

      expect(h.broadcastJoin).toHaveBeenCalledTimes(1)
      expect(h.broadcastJoin).toHaveBeenCalledWith(
        room,
        { characterId: 'char-1', currentRoomId: 5 },
        { change: 'entered' },
      )
      expect(presentAtBroadcast).toBe(true) // add가 방송보다 선행
      expect(registeredAtBroadcast).toBe(true) // 등록이 방송보다 선행
      expect(order).toEqual(['broadcastJoin', 'onRoomEntered'])
    })

    it('신규 배치는 인자로 받은 live를 그대로 등록하고 그 참조를 반환한다', () => {
      const character = makeCharacter('char-1', 5)
      h = makeHarness(character)
      const entry = createLiveCharacterEntry(h.deps)
      const live: LiveCharacter = { character, inventory: [] }

      const placed = entry.place(live)

      expect(placed).toBe(live)
      expect(h.registry.get('char-1')).toBe(live)
    })

    it('이미 점유자면(멱등 no-op) 인자가 아니라 레지스트리의 기준 엔트리를 반환한다(겹친 hydrate)', () => {
      // 두 hydrate가 겹치면 뒤 place의 인자는 hydrate했다가 버려지는 사본이다. 기준은 먼저 등록된 엔트리다.
      const character = makeCharacter('char-1', 5)
      h = makeHarness(character)
      const entry = createLiveCharacterEntry(h.deps)
      const registered: LiveCharacter = { character, inventory: [makeObject('obj-picked')] }
      entry.place(registered)
      const discarded: LiveCharacter = { character: { ...character }, inventory: [] }

      const placed = entry.place(discarded)

      expect(placed).toBe(registered)
      expect(h.registry.get('char-1')).toBe(registered)
    })

    it('재접속(이미 점유자)이면 broadcastJoin을 다시 호출하지 않는다', () => {
      const character = makeCharacter('char-1', 5)
      h = makeHarness(character)
      const entry = createLiveCharacterEntry(h.deps)

      entry.place({ character, inventory: [] })
      entry.place({ character, inventory: [] })

      expect(h.broadcastJoin).toHaveBeenCalledTimes(1)
      expect(h.broadcastLeave).not.toHaveBeenCalled()
    })
  })

  describe('release', () => {
    it('occupants에서 제거하고 onRoomLeft는 delete 이후에 호출한다(순서 계약)', () => {
      const character = makeCharacter('char-1', 5)
      h = makeHarness(character)
      const room = h.rooms.get(5)!
      const entry = createLiveCharacterEntry(h.deps)
      entry.place({ character, inventory: [] })

      // onRoomLeft 호출 시점에 occupants가 이미 비어 있음을 관측한다.
      let occupantsAtHook = -1
      h.onRoomLeft.mockImplementation(() => {
        occupantsAtHook = room.occupants.size
      })

      entry.release('char-1')

      expect(room.occupants.has('char-1')).toBe(false)
      expect(h.onRoomLeft).toHaveBeenCalledTimes(1)
      expect(occupantsAtHook).toBe(0) // delete가 hook보다 선행
      expect(h.registry.has('char-1')).toBe(false)
    })

    it('미등록 characterId는 no-op(throw·훅 호출 없음)', () => {
      h = makeHarness(null)
      const entry = createLiveCharacterEntry(h.deps)
      expect(() => entry.release('unknown')).not.toThrow()
      expect(h.onRoomLeft).not.toHaveBeenCalled()
      expect(h.broadcastLeave).not.toHaveBeenCalled()
    })

    it('broadcastLeave를 exited 문맥으로 delete 앞에 1회 호출한다(순서 broadcastLeave → delete → onRoomLeft)', () => {
      const character = makeCharacter('char-1', 5)
      h = makeHarness(character)
      const room = h.rooms.get(5)!
      const entry = createLiveCharacterEntry(h.deps)
      entry.place({ character, inventory: [] })

      const order: string[] = []
      let presentAtBroadcast = false
      let registeredAtBroadcast = false
      let presentAtHook = true
      h.broadcastLeave.mockImplementation(() => {
        order.push('broadcastLeave')
        presentAtBroadcast = room.occupants.has('char-1')
        registeredAtBroadcast = h.registry.has('char-1')
      })
      h.onRoomLeft.mockImplementation(() => {
        order.push('onRoomLeft')
        presentAtHook = room.occupants.has('char-1')
      })

      entry.release('char-1')

      expect(h.broadcastLeave).toHaveBeenCalledTimes(1)
      expect(h.broadcastLeave).toHaveBeenCalledWith(
        room,
        { characterId: 'char-1', currentRoomId: 5 },
        { change: 'exited' },
      )
      expect(presentAtBroadcast).toBe(true) // 방송 시점엔 아직 점유자
      expect(registeredAtBroadcast).toBe(true) // 방송 시점엔 아직 레지스트리에 있음
      expect(presentAtHook).toBe(false) // delete가 onRoomLeft보다 선행(기존 계약 보존)
      expect(order).toEqual(['broadcastLeave', 'onRoomLeft'])
      expect(h.registry.has('char-1')).toBe(false)
    })

    it('방이 해석되지 않으면 broadcastLeave를 호출하지 않고 레지스트리에서만 제거한다', () => {
      h = makeHarness(null)
      // 그래프에 없는 방(999)을 currentRoom으로 가진 라이브 엔트리를 직접 등록한다.
      h.registry.register({ character: makeCharacter('char-9', 999), inventory: [] })
      const entry = createLiveCharacterEntry(h.deps)

      entry.release('char-9')

      expect(h.broadcastLeave).not.toHaveBeenCalled()
      expect(h.onRoomLeft).not.toHaveBeenCalled()
      expect(h.registry.has('char-9')).toBe(false)
    })

    it('레지스트리엔 있지만 방 점유 집합에 없으면 broadcastLeave 없이 기존 정리만 수행한다', () => {
      const character = makeCharacter('char-1', 5)
      h = makeHarness(character)
      const room = h.rooms.get(5)!
      // place를 거치지 않고 등록만 한다 — 점유 집합에는 없다.
      h.registry.register({ character, inventory: [] })
      const entry = createLiveCharacterEntry(h.deps)

      entry.release('char-1')

      expect(h.broadcastLeave).not.toHaveBeenCalled()
      expect(h.onRoomLeft).toHaveBeenCalledTimes(1)
      expect(h.onRoomLeft).toHaveBeenCalledWith(room, { characterId: 'char-1', currentRoomId: 5 })
      expect(room.occupants.has('char-1')).toBe(false)
      expect(h.registry.has('char-1')).toBe(false)
    })
  })
})
