import { describe, it, expect, vi } from 'vitest'
import { StatIndex, type ServerEvent } from 'shared'
import { FIGHTER, THIEF } from '../../combat/constants.js'
import { F_SET, OSPECI } from '../../world/hexFlags.js'
import { NO_FLAGS } from '../../world/roomFixtures.testutil.js'
import { liveMissingError } from '../writeBackCaster.js'
import { observer } from './castHandler.testutil.js'
import {
  actor,
  drinkCommand,
  eventsOf,
  makeOtherRoom,
  makePotion,
  setupItemUse,
  type ItemUseHarness,
  type ItemUseSetupOptions,
  typesOf,
} from './itemUse.testutil.js'

/**
 * item:drink 특수 물약(OSPECI, magic1.c:540-600, D6) — pdice 1~5 효과·소비 규칙. 특수 분기 뒤 게이트(6~17)는
 * 타지 않으므로 담긴 주문·충전·방 플래그·성향·은신과 무관하게 효과·통지·소비를 한다.
 */

vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

/** OSPECI 물약 — 데이터처럼 주문 없음(magicpower 0)·충전 1이 기본이다. */
function special(pdice: number, overrides: Parameters<typeof makePotion>[0] = {}) {
  return makePotion({
    _id: 'sp-1',
    name: '신비약',
    keys: ['신비약'],
    magicpower: 0,
    shotscur: 1,
    shotsmax: 1,
    pdice,
    flags: F_SET(NO_FLAGS, OSPECI),
    ...overrides,
  })
}

function drinkSpecial(
  pdice: number,
  options: ItemUseSetupOptions = {},
  overrides: Parameters<typeof makePotion>[0] = {},
): { h: ItemUseHarness; events: readonly ServerEvent[] } {
  const h = setupItemUse({ inventory: [special(pdice, overrides)], ...options })
  const events = eventsOf(h.drink(drinkCommand({ objectId: 'sp-1' }), actor))
  return { h, events }
}

const characterOf = (h: ItemUseHarness) => {
  const live = h.liveRegistry.get(actor.characterId)
  if (live === undefined) throw new Error('라이브 엔트리 없음')
  return live.character
}
const statSum = (stats: readonly number[]) => stats.reduce((a, b) => a + b, 0)

describe('item:drink — 특수 물약 공통', () => {
  it.each<[string, number, number | undefined, number]>([
    ['주안과 하루 감소(magic1.c:545)', 1, 172_800, 86_400],
    ['주안과 하루 미만은 0(:543-544)', 1, 86_399, 0],
    ['주안과 키 없음은 0', 1, undefined, 0],
    ['노안과 키 없음에서 하루 증가(:552)', 3, undefined, 86_400],
    ['노안과 기존 누적에 하루 증가(:552)', 3, 100, 86_500],
    ['노안과 상한 포화(32비트)', 3, 2_147_483_646, 2_147_483_647],
  ])('%s — pdice %i, 누적 %s초 → %i초, 소비·통지', (_label, pdice, before, after) => {
    const character = before === undefined ? {} : { playedSeconds: before }
    const { h, events } = drinkSpecial(pdice, { character, others: [observer()] })

    expect(characterOf(h).playedSeconds).toBe(after)
    expect(typesOf(events)).toEqual(['character:stats', 'item:consumed', 'inventory:removed'])
    expect(events[1]).toEqual({ type: 'item:consumed', action: 'drink', itemName: '신비약' })
    expect(h.marks).toEqual([
      ['character', actor.characterId],
      ['objectDeleted', 'sp-1'],
    ])
    const observed = h.sendToCharacter.mock.calls.filter(([, e]) => e.type === 'item:observed')
    expect(observed).toHaveLength(1)
  })

  it.each([1, 3])('pdice %i: 확정 시점에 라이브가 없으면 error만 내고 소비하지 않는다', (pdice) => {
    const h = setupItemUse({ inventory: [special(pdice)], others: [observer()] })
    // 확정 단계의 재조회만 실패시킨다(pdice 2·4 케이스와 같은 방식).
    vi.mocked(h.liveRegistry.get).mockRestore()
    const realGet = h.liveRegistry.get.bind(h.liveRegistry)
    vi.spyOn(h.liveRegistry, 'get').mockImplementation((id) =>
      new Error().stack?.includes('commitCharacterDoc') === true ? undefined : realGet(id),
    )

    const events = eventsOf(h.drink(drinkCommand({ objectId: 'sp-1' }), actor))

    expect(events).toEqual([liveMissingError('d1')])
    expect(h.marks).toEqual([])
    const observed = h.sendToCharacter.mock.calls.filter(([, e]) => e.type === 'item:observed')
    expect(observed).toEqual([])
  })

  it.each([1, 2, 3, 4])(
    'pdice %i는 충전과 무관하게 즉시 파괴한다 — 충전 2여도 inventory:removed(:592-598)',
    (pdice) => {
      const { h, events } = drinkSpecial(pdice, {}, { shotscur: 2, shotsmax: 2 })

      expect(typesOf(events).slice(-2)).toEqual(['item:consumed', 'inventory:removed'])
      expect(h.liveRegistry.get(actor.characterId)?.inventory).toEqual([])
      expect(h.marks.at(-1)).toEqual(['objectDeleted', 'sp-1'])
      expect(h.markObjectDirty).not.toHaveBeenCalled()
    },
  )

  it('특수 분기는 6~17단계를 타지 않는다 — 주문·충전 없음, 은신 중이어도 은신을 풀지 않는다', () => {
    const { h, events } = drinkSpecial(1, { character: { hidden: { until: 10_000 } } })

    expect(typesOf(events)).toEqual(['character:stats', 'item:consumed', 'inventory:removed'])
    expect(h.releaseStealth).not.toHaveBeenCalled()
    expect(h.rngSpy).not.toHaveBeenCalled()
  })
})

describe('item:drink — pdice 2 성향과', () => {
  it.each([
    [false, true],
    [true, false],
  ])('chaos %s → %s로 뒤집고 소비한다(:547-550)', (before, after) => {
    const { h, events } = drinkSpecial(2, { character: { chaos: before } })

    expect(characterOf(h).chaos).toBe(after)
    expect(typesOf(events)).toEqual(['character:stats', 'item:consumed', 'inventory:removed'])
    expect(h.marks).toEqual([
      ['character', actor.characterId],
      ['objectDeleted', 'sp-1'],
    ])
  })
})

describe('item:drink — pdice 4 약병', () => {
  it('능력치 합이 상한+3 이하면 다섯 능력치를 1씩 올린다(:554-575)', () => {
    // 레벨 7·FIGHTER(THIEF 이하): total_st = 54 + 1 = 55. 합 50이면 올린다.
    const { h, events } = drinkSpecial(4, {
      character: { class: FIGHTER, level: 7, stats: [10, 10, 10, 10, 10] },
    })

    expect(characterOf(h).stats).toEqual([11, 11, 11, 11, 11])
    expect(typesOf(events)).toEqual(['character:stats', 'item:consumed', 'inventory:removed'])
  })

  it('경계: 합이 total_st+3이면 올리고, total_st+4면 효과 없이 소비만 한다', () => {
    // total_st = 54 + trunc(7/4) = 55 → 경계 58·59.
    const at = drinkSpecial(4, {
      character: { class: FIGHTER, level: 7, stats: [12, 12, 12, 11, 11] },
    })
    const over = drinkSpecial(4, {
      character: { class: FIGHTER, level: 7, stats: [12, 12, 12, 12, 11] },
    })

    expect(statSum(characterOf(at.h).stats)).toBe(58 + 5)
    expect(characterOf(over.h).stats).toEqual([12, 12, 12, 12, 11])
    expect(typesOf(over.events)).toEqual(['item:consumed', 'inventory:removed'])
  })

  it('THIEF 초과 직업은 상한에 25를 더한다', () => {
    // total_st = 54 + 1 + 25 = 80. 합 83이면 올리고 84면 올리지 않는다.
    const up = drinkSpecial(4, {
      character: { class: THIEF + 1, level: 7, stats: [17, 17, 17, 16, 16] },
    })
    const none = drinkSpecial(4, {
      character: { class: THIEF, level: 7, stats: [17, 17, 17, 16, 16] },
    })

    expect(characterOf(up.h).stats[StatIndex.strength]).toBe(18)
    expect(characterOf(none.h).stats[StatIndex.strength]).toBe(17)
  })
})

describe('item:drink — pdice 5 초인의 돌', () => {
  it('목적지 방(value)으로 옮기고 충전 0 → 1 미만이라 파괴한다(:576-582·:592-598)', () => {
    const to = makeOtherRoom()
    const { h, events } = drinkSpecial(
      5,
      { rooms: [to], others: [observer()] },
      { value: to.roomId, shotscur: 0 },
    )

    expect(characterOf(h).currentRoom).toBe(to.roomId)
    expect(h.room.occupants.has(actor.characterId)).toBe(false)
    expect(to.occupants.has(actor.characterId)).toBe(true)
    expect(typesOf(events)).toEqual(['world:room', 'item:consumed', 'inventory:removed'])
    expect(events[0]).toEqual(expect.objectContaining({ type: 'world:room', roomId: to.roomId }))
    expect(h.relocate.broadcastLeave).toHaveBeenCalledWith(
      h.room,
      { characterId: actor.characterId, currentRoomId: h.room.roomId },
      { change: 'exited' },
    )
    expect(h.relocate.broadcastJoin).toHaveBeenCalledWith(
      to,
      { characterId: actor.characterId, currentRoomId: h.room.roomId },
      { change: 'entered' },
    )
    expect(h.relocate.onRoomLeft).toHaveBeenCalledTimes(1)
    expect(h.relocate.onRoomEntered).toHaveBeenCalledTimes(1)
    expect(h.marks).toEqual([
      ['character', actor.characterId],
      ['objectDeleted', 'sp-1'],
    ])
  })

  it('충전이 남으면(2 → 1) 파괴하지 않고 충전만 줄인다', () => {
    const to = makeOtherRoom()
    const { h, events } = drinkSpecial(5, { rooms: [to] }, { value: to.roomId, shotscur: 2 })

    expect(typesOf(events)).toEqual(['world:room', 'item:consumed', 'inventory:updated'])
    expect(h.liveRegistry.get(actor.characterId)?.inventory[0]?.shotscur).toBe(1)
    expect(h.marks.at(-1)).toEqual(['objectDirty', 'sp-1'])
  })

  it.each([
    ['레벨이 hilevel 초과', { hilevel: 5 }],
    ['레벨이 lolevel 미만', { lolevel: 10 }],
  ])('%s면 옮기지 않고 소비·통지만 한다', (_label, limits) => {
    const to = makeOtherRoom(limits)
    const { h, events } = drinkSpecial(5, { rooms: [to] }, { value: to.roomId })

    expect(characterOf(h).currentRoom).toBe(h.room.roomId)
    expect(typesOf(events)).toEqual(['item:consumed', 'inventory:removed'])
    expect(h.relocate.broadcastLeave).not.toHaveBeenCalled()
  })

  it('목적지 방이 없으면(원본 load_rom 실패) 옮기지 않고 소비한다', () => {
    const { h, events } = drinkSpecial(5, {}, { value: 4242 })

    expect(characterOf(h).currentRoom).toBe(h.room.roomId)
    expect(typesOf(events)).toEqual(['item:consumed', 'inventory:removed'])
  })

  it('옮긴 뒤 문서 확정에서 라이브 엔트리가 없으면 error{internal}만 돌려주고 소비·통지하지 않는다', () => {
    const to = makeOtherRoom()
    const h = setupItemUse({
      inventory: [special(5, { value: to.roomId })],
      rooms: [to],
      others: [observer()],
    })
    // 도착 훅이 라이브 엔트리를 지운 상황(세션 종료 경합) — 재배치는 이미 끝났다(부분 반영, attack 선례).
    h.relocate.onRoomEntered.mockImplementation(() => h.liveRegistry.remove(actor.characterId))

    const events = eventsOf(h.drink(drinkCommand({ objectId: 'sp-1' }), actor))

    expect(events).toEqual([liveMissingError('d1')])
    expect(h.marks).toEqual([])
    const observed = h.sendToCharacter.mock.calls.filter(([, e]) => e.type === 'item:observed')
    expect(observed).toEqual([])
  })

  it('관찰 통지는 옮긴 뒤 방에 간다(원본 broadcast_rom이 이동 뒤 rom_num을 읽는다)', () => {
    const to = makeOtherRoom()
    const { h } = drinkSpecial(5, { rooms: [to], others: [observer()] }, { value: to.roomId })

    const observedRooms = h.sendToCharacter.mock.calls.filter(([, e]) => e.type === 'item:observed')
    // 목적지 방에는 다른 점유자가 없으므로 아무도 받지 않는다 — 출발 방 관찰자도 받지 않는다.
    expect(observedRooms).toEqual([])
  })
})

describe('item:drink — pdice 2·4 문서 확정 실패', () => {
  it.each<[number, ItemUseSetupOptions]>([
    [2, {}],
    [4, { character: { class: FIGHTER, level: 7, stats: [10, 10, 10, 10, 10] } }],
  ])(
    'pdice %i: 확정 시점에 라이브 엔트리가 없으면 error{internal}만 돌려주고 소비·통지하지 않는다',
    (pdice, options) => {
      const h = setupItemUse({ inventory: [special(pdice)], others: [observer()], ...options })
      // 확정 단계의 재조회만 실패시킨다(세션 종료 경합). 앞선 게이트 조회는 그대로 둔다.
      // 하네스의 계수용 spy를 걷어 원래 조회를 붙잡는다.
      vi.mocked(h.liveRegistry.get).mockRestore()
      const realGet = h.liveRegistry.get.bind(h.liveRegistry)
      vi.spyOn(h.liveRegistry, 'get').mockImplementation((id) =>
        new Error().stack?.includes('commitCharacterDoc') === true ? undefined : realGet(id),
      )

      const events = eventsOf(h.drink(drinkCommand({ objectId: 'sp-1' }), actor))

      expect(events).toEqual([liveMissingError('d1')])
      expect(h.marks).toEqual([])
      const observed = h.sendToCharacter.mock.calls.filter(([, e]) => e.type === 'item:observed')
      expect(observed).toEqual([])
    },
  )
})

describe('item:drink — 특수 물약 문서 확정(전투상태 hp·mp)', () => {
  const carry = {
    hpCurrent: 42,
    mpCurrent: 7,
    nextAttackAt: 0,
    nextCastAt: 0,
    charmList: [],
    charmedPlayers: [],
    charmedUntil: 0,
  }

  it.each([
    ['pdice 2', 2, {}],
    ['pdice 4', 4, {}],
    ['pdice 5', 5, { value: 1001 }],
  ] as const)('%s는 등록 전투상태의 hp·mp를 문서에 얹어 확정한다', (_label, pdice, overrides) => {
    const { h } = drinkSpecial(
      pdice,
      {
        carry,
        rooms: [makeOtherRoom()],
        character: {
          hpCurrent: 10,
          mpCurrent: 1,
          class: FIGHTER,
          level: 7,
          stats: [10, 10, 10, 10, 10],
        },
      },
      overrides,
    )

    expect(characterOf(h)).toEqual(expect.objectContaining({ hpCurrent: 42, mpCurrent: 7 }))
    const marked = h.markCharacterDirty.mock.calls.at(-1)?.[1]
    expect(marked).toEqual(expect.objectContaining({ hpCurrent: 42, mpCurrent: 7 }))
    expect(h.combatRegistry.get(actor.characterId)?.hpCurrent).toBe(42)
  })
})
