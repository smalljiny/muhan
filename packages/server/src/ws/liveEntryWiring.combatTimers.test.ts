import type { Character } from 'shared'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createCombatRegistry, type CombatRegistry } from '../combat/combatRegistry.js'
import { createCombatTimerMemory, type CombatTimerMemory } from '../combat/combatTimerMemory.js'
import type { PlayerCombatState } from '../combat/playerState.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import type { LiveCharacterEntry } from '../world/liveCharacterEntry.js'
import {
  createLiveCharacterRegistry,
  type LiveCharacterRegistry,
} from '../world/liveCharacterRegistry.js'
import { makeRoom } from '../world/roomFixtures.testutil.js'
import { assembleLiveEntry, wrapLiveEntryWithCombat } from './liveEntryWiring.js'

/** 전투상태의 만료 시각이 세션 종결을 넘겨 이어지는지 본다(#426). 진입 코어와 레지스트리는 실물이다. */
const ID = 'char-1'
const START = 1_000
const DOC = { hpCurrent: 42, mpCurrent: 15 }
const TIMERS = {
  nextAttackAt: START + 3,
  nextCastAt: START + 5,
  nextKickAt: START + 6,
  nextTurnAt: START + 30,
  charmedUntil: START + 60,
}

describe('wrapLiveEntryWithCombat — 대기 잇기', () => {
  const room = makeRoom({ roomId: 1 })
  const logger = { warn: vi.fn(), error: vi.fn() }
  const clearEnmity = vi.fn()
  let now: number
  /** 저장소가 돌려주는 문서의 값. 사례가 바꾸면 다음 hydrate가 읽는 문서가 달라진다. */
  let stored: Partial<Character>
  let combatRegistry: CombatRegistry
  let liveRegistry: LiveCharacterRegistry
  let combatTimers: CombatTimerMemory
  let core: LiveCharacterEntry
  let entry: LiveCharacterEntry

  beforeEach(() => {
    vi.resetAllMocks()
    room.occupants.clear()
    now = START
    stored = { ...DOC }
    combatRegistry = createCombatRegistry()
    liveRegistry = createLiveCharacterRegistry()
    combatTimers = createCombatTimerMemory()
    core = assembleLiveEntry(
      {
        characterRepo: {
          findById: (id) => Promise.resolve(makeCharacter({ _id: id, currentRoom: 1, ...stored })),
          hydrateInventory: () => Promise.resolve([]),
        },
        liveRegistry,
        peekPending: () => undefined,
        peekPendingObjects: () => [],
        whenUnfenced: () => Promise.resolve(),
        now: () => now,
        logger,
      },
      {
        resolveRoom: (id) => (id === 1 ? room : undefined),
        broadcastJoin: vi.fn(),
        broadcastLeave: vi.fn(),
        onRoomEntered: vi.fn(),
        onRoomLeft: vi.fn(),
      },
    )
    entry = wrapLiveEntryWithCombat(core, {
      combatRegistry,
      now: () => now,
      logger,
      clearEnmity,
      combatTimers,
    })
  })

  const login = async (id = ID): Promise<PlayerCombatState> => {
    entry.place(await entry.hydrate(id))
    return combatOf(id)
  }

  function combatOf(id = ID): PlayerCombatState {
    const state = combatRegistry.get(id)
    if (state === undefined) throw new Error('전투상태가 없다')
    return state
  }

  function expectNoTimers(state: PlayerCombatState): void {
    expect(state).toMatchObject({ nextAttackAt: 0, nextCastAt: 0, charmedUntil: 0 })
    expect(state).not.toHaveProperty('nextKickAt')
    expect(state).not.toHaveProperty('nextTurnAt')
  }

  it('첫 로그인은 대기 없이 시작한다', async () => {
    expectNoTimers(await login())
  })

  it('종결 뒤 다시 들어오면 다섯 만료 시각이 그대로다', async () => {
    const before = await login()
    Object.assign(before, TIMERS)
    entry.release(ID)
    expect(combatRegistry.has(ID)).toBe(false)

    now = START + 1
    const after = await login()

    expect(after).not.toBe(before)
    expect(after).toMatchObject(TIMERS)
    expect(combatTimers.size).toBe(0)
  })

  it('체력·도력은 문서의 값이고 매혹한 목록은 비어 있다', async () => {
    Object.assign(await login(), {
      ...TIMERS,
      hpCurrent: 1,
      mpCurrent: 2,
      charmList: ['고블린'],
      charmedPlayers: ['char-2'],
    })
    entry.release(ID)

    expect(await login()).toMatchObject({ ...DOC, charmList: [], charmedPlayers: [] })
  })

  it('나가 있는 동안 지난 대기는 잇지 않는다', async () => {
    Object.assign(await login(), TIMERS)
    entry.release(ID)

    now = TIMERS.nextKickAt
    const after = await login()

    expect(after).toMatchObject({
      nextAttackAt: 0,
      nextCastAt: 0,
      nextTurnAt: TIMERS.nextTurnAt,
      charmedUntil: TIMERS.charmedUntil,
    })
    expect(after).not.toHaveProperty('nextKickAt')
  })

  it('다른 캐릭터는 그 대기를 받지 않는다', async () => {
    Object.assign(await login(), TIMERS)
    entry.release(ID)

    expectNoTimers(await login('char-2'))
  })

  it('등록된 전투상태가 있는 재연결은 그 값을 잇고 기록을 보지 않는다', async () => {
    const before = await login()
    combatTimers.remember({ ...before, ...TIMERS }, now)
    Object.assign(before, { hpCurrent: 7, nextAttackAt: START + 1, nextTurnAt: START + 2 })
    const take = vi.spyOn(combatTimers, 'take')

    const after = await login()

    expect(after).toMatchObject({
      hpCurrent: 7,
      nextAttackAt: START + 1,
      nextCastAt: 0,
      nextTurnAt: START + 2,
      charmedUntil: 0,
    })
    expect(take).not.toHaveBeenCalled()
  })

  it('재연결의 전투상태는 새로 읽은 문서가 아니라 레지스트리의 엔트리로 조립한다', async () => {
    // 레지스트리에 엔트리가 있으면 hydrate는 다시 읽지 않는다. 새 문서는 배치 전에 겹친 hydrate에서만 생긴다.
    const first = await entry.hydrate(ID)
    stored = { ...stored, level: first.character.level + 1 }
    const reread = await entry.hydrate(ID)
    expect(reread.character.level).toBe(first.character.level + 1)
    entry.place(first)
    const before = combatOf()

    const placed = entry.place(reread)

    expect(placed).toBe(first)
    expect(liveRegistry.get(ID)).toBe(first)
    expect(combatOf()).not.toBe(before)
    expect(combatOf().level).toBe(first.character.level)
  })

  it('전투상태가 없는 캐릭터의 종결은 던지지 않고 앞서 남긴 기록도 지우지 않는다', async () => {
    expect(() => entry.release('nobody')).not.toThrow()

    Object.assign(await login(), TIMERS)
    entry.release(ID)
    entry.release(ID)

    expect(await login()).toMatchObject(TIMERS)
    expect(logger.error).not.toHaveBeenCalled()
  })

  it('적대 정리 → 점유 해제 → 기억하기 → 전투상태 제거 순서로 끝낸다', async () => {
    await login()
    const steps: string[] = []
    clearEnmity.mockImplementation(() => void steps.push('enmity'))
    vi.spyOn(combatTimers, 'remember').mockImplementation(() => {
      steps.push(liveRegistry.get(ID) === undefined ? 'remember' : 'remember-before-release')
    })
    const remove = combatRegistry.remove
    vi.spyOn(combatRegistry, 'remove').mockImplementation((id) => {
      steps.push('remove')
      remove(id)
    })

    entry.release(ID)

    expect(steps).toEqual(['enmity', 'remember', 'remove'])
    expect(clearEnmity).toHaveBeenCalledWith(ID)
  })

  it('기억하기가 던져도 점유 해제와 전투상태 제거가 끝나고 로그가 한 번 남는다', async () => {
    await login()
    const err = new Error('기억 실패')
    vi.spyOn(combatTimers, 'remember').mockImplementation(() => {
      throw err
    })

    expect(() => entry.release(ID)).not.toThrow()

    expect(room.occupants.has(ID)).toBe(false)
    expect(liveRegistry.get(ID)).toBeUndefined()
    expect(combatRegistry.has(ID)).toBe(false)
    expect(logger.error).toHaveBeenCalledTimes(1)
    expect(logger.error).toHaveBeenCalledWith({ err, characterId: ID }, expect.any(String))
  })

  it('꺼내기가 던져도 대기 없이 등록되고 로그가 한 번 남는다', async () => {
    Object.assign(await login(), TIMERS)
    entry.release(ID)
    const err = new Error('꺼내기 실패')
    vi.spyOn(combatTimers, 'take').mockImplementation(() => {
      throw err
    })

    const after = await login()

    expectNoTimers(after)
    expect(after).toMatchObject(DOC)
    expect(room.occupants.has(ID)).toBe(true)
    expect(logger.error).toHaveBeenCalledTimes(1)
    expect(logger.error).toHaveBeenCalledWith({ err, characterId: ID }, expect.any(String))
  })
})
