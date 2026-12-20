import { afterEach, describe, it, expect, vi } from 'vitest'
import {
  resolveHpMax,
  resolveMpMax,
  type Character,
  type CreatureInstance,
  type ObjectInstance,
  type RoomNode,
} from 'shared'
import { assembleDeathSeams } from './assembleDeathSeams.js'
import {
  flagsHex,
  makeCreature,
  makeItem,
  makeRoom,
  roomFlags,
} from '../world/roomFixtures.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { buildSpawnTemplateIndex, createInstanceIdAllocator } from '../world/spawn.js'
import { createCreatureLedgers } from '../combat/creatureLedgers.js'
import { createCombatRegistry } from '../combat/combatRegistry.js'
import { assemblePlayerCombatState } from '../combat/assemblePlayerCombatState.js'
import { composeCharacterFlags } from '../character/flags.js'
import { planDeathEquipmentDrop } from '../items/deathDrop.js'
import { WIELD_SLOT } from '../items/taxonomy.js'
import { ONEWEV } from '../items/flags.js'
import { RSUVIV } from '../world/moveGates.js'
import { F_ISSET, OCURSE, OPERM2, OTEMPP } from '../world/hexFlags.js'

/**
 * firePlayerDeath 장비 낙하 통합(스펙 §3.2, 오라클 `creature.c:471-497` `die()` PLAYER 분기).
 *
 * 준비 단계가 낙하 계획·부활 소지품·바닥 아이템·재조립 전투상태를 만들고, 확정 단계가 바닥 투입(1')과
 * objects 마킹(5)을 격리해 실행하는지 고정한다. 준비 실패(D5)는 장비 처리 없이 부활을 계속한다.
 *
 * 라이브·전투 레지스트리는 실제 구현을 쓴다. 낙하 계획 함수와 전투상태 조립기는 준비 실패 주입을 위해서만
 * 통과형 spy로 감싼다(기본 동작은 실제 구현 그대로).
 */

vi.mock('../items/deathDrop.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../items/deathDrop.js')>()
  return { ...actual, planDeathEquipmentDrop: vi.fn(actual.planDeathEquipmentDrop) }
})

vi.mock('../combat/assemblePlayerCombatState.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/assemblePlayerCombatState.js')>()
  return { ...actual, assemblePlayerCombatState: vi.fn(actual.assemblePlayerCombatState) }
})

const CHARACTER_ID = 'char-1'
const DEATH_ROOM_ID = 50
const REVIVE_ROOM_ID = 1008
const NOW = 500

function worn(id: string, slot: number, overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({ _id: id, name: id, equipped: true, slot, ...overrides })
}

/** 무기(19, adjustment 3)·몸(0, armor 20)·머리(1, armor 5)·비착용 소지품으로 이뤄진 기본 소지품. */
function baseInventory(): ObjectInstance[] {
  return [
    makeObjectInstance({ _id: 'pouch', name: 'pouch' }),
    worn('head', 1, { armor: 5 }),
    worn('weapon', WIELD_SLOT, { adjustment: 3, ndice: 1, sdice: 6 }),
    worn('body', 0, { armor: 20 }),
  ]
}

function setup(inventory: readonly ObjectInstance[] = baseInventory()) {
  const liveRegistry = createLiveCharacterRegistry()
  const combatRegistry = createCombatRegistry()
  const logger = { error: vi.fn() }
  const markCharacterDirty = vi.fn()
  const markObjectDirty = vi.fn()
  const markObjectDeleted = vi.fn()
  const reviveRoom = makeRoom({ roomId: REVIVE_ROOM_ID, name: '부활의 방' })
  const existing = makeItem('floor-0', '먼지')
  const room = makeRoom({
    roomId: DEATH_ROOM_ID,
    items: [existing],
    occupants: new Set([CHARACTER_ID, 'char-2']),
  })

  // 점유 이동 훅 시점에 사망한 방 바닥 아이템 수를 기록한다 — 투입(1')과 점유 이동(2)의 상대 순서.
  const itemsAtLeft: number[] = []
  const onRoomLeft = vi.fn((left: RoomNode) => {
    itemsAtLeft.push(left.items.length)
  })

  const seams = assembleDeathSeams({
    liveRegistry,
    ledgers: createCreatureLedgers(),
    markCharacterDirty,
    creatureDeathDeps: {
      templates: buildSpawnTemplateIndex([]),
      alloc: createInstanceIdAllocator(),
    },
    logger,
    playerDeathDeps: {
      resolveRoom: (roomId) => (roomId === REVIVE_ROOM_ID ? reviveRoom : undefined),
      combatRegistry,
      onRoomEntered: vi.fn(),
      onRoomLeft,
      markObjectDirty,
      markObjectDeleted,
    },
  })

  const seed: Character = makeCharacter({
    _id: CHARACTER_ID,
    experience: 100_000,
    currentRoom: DEATH_ROOM_ID,
  })
  liveRegistry.register({ character: seed, inventory })
  const dead = assemblePlayerCombatState(
    { character: seed, inventory },
    composeCharacterFlags(seed, NOW),
    {
      hpCurrent: 0,
      mpCurrent: 3,
      nextAttackAt: 777,
      nextCastAt: 888,
      charmList: ['고블린'],
      charmedPlayers: [],
      charmedUntil: 0,
    },
  )
  combatRegistry.register(dead)

  return {
    liveRegistry,
    combatRegistry,
    logger,
    markCharacterDirty,
    markObjectDirty,
    markObjectDeleted,
    reviveRoom,
    room,
    existing,
    itemsAtLeft,
    seed,
    dead,
    seams,
  }
}

function killerOf(): CreatureInstance {
  return makeCreature(`${DEATH_ROOM_ID}:c0`, '몹A', { enemies: [CHARACTER_ID] })
}

const idsOf = (docs: readonly ObjectInstance[] | undefined): string[] =>
  (docs ?? []).map((doc) => doc._id)

afterEach(() => {
  vi.clearAllMocks()
})

describe('firePlayerDeath — 장비 낙하(스펙 §3.2)', () => {
  it('몬스터 처치: 무기는 사망한 방 바닥 이름 순서 자리에 OPERM2·OTEMPP로 놓이고 나머지 착용품은 내려 소지품에 남는다', () => {
    const ctx = setup()

    ctx.seams.firePlayerDeath(ctx.dead, ctx.room, NOW, killerOf())

    // 이름 순서 삽입(D9) — 'weapon'(ASCII) < '먼지'.
    expect(ctx.room.items.map((item) => item.instanceId)).toEqual(['drop:weapon', 'floor-0'])
    const weapon = ctx.room.items[0]!
    expect(F_ISSET(weapon.flags, OPERM2)).toBe(true)
    expect(F_ISSET(weapon.flags, OTEMPP)).toBe(true)
    const inventory = ctx.liveRegistry.get(CHARACTER_ID)?.inventory
    expect(idsOf(inventory)).toEqual(['pouch', 'head', 'body'])
    for (const doc of inventory ?? []) {
      expect(doc.equipped).toBe(false)
      expect(doc.slot).toBeNull()
    }
    expect(ctx.logger.error).not.toHaveBeenCalled()
  })

  it('DoT 사망(killer 없음): 착용품이 모두 사망한 방 바닥으로 가고 temp_perm은 무기뿐이다', () => {
    const ctx = setup()

    ctx.seams.firePlayerDeath(ctx.dead, ctx.room, NOW)

    // 낙하 순서(weapon → body → head)대로 하나씩 이름 순서 자리에 넣는다(D9).
    expect(ctx.room.items.map((item) => item.instanceId)).toEqual([
      'drop:body',
      'drop:head',
      'drop:weapon',
      'floor-0',
    ])
    const [body, head, weapon] = ctx.room.items
    expect(F_ISSET(weapon!.flags, OTEMPP)).toBe(true)
    expect(F_ISSET(body!.flags, OTEMPP)).toBe(false)
    expect(F_ISSET(head!.flags, OPERM2)).toBe(false)
    expect(idsOf(ctx.liveRegistry.get(CHARACTER_ID)?.inventory)).toEqual(['pouch'])
  })

  it('RSUVIV 방 사망은 장비와 바닥을 바꾸지 않는다', () => {
    const inventory = baseInventory()
    const ctx = setup(inventory)
    const arena = makeRoom({
      roomId: DEATH_ROOM_ID,
      flags: roomFlags(RSUVIV),
      items: [ctx.existing],
      occupants: new Set([CHARACTER_ID]),
    })

    ctx.seams.firePlayerDeath(ctx.dead, arena, NOW, killerOf())

    expect(arena.items).toEqual([ctx.existing])
    expect(ctx.liveRegistry.get(CHARACTER_ID)?.inventory).toEqual(inventory)
    expect(ctx.markObjectDirty).not.toHaveBeenCalled()
    expect(ctx.markObjectDeleted).not.toHaveBeenCalled()
  })

  it('퀘스트·ONEWEV·OCURSE 착용품은 착용한 채 부활 소지품에 남는다', () => {
    const ctx = setup([
      worn('quest-weapon', WIELD_SLOT, { questnum: 2 }),
      worn('onewev-body', 0, { flags: flagsHex(ONEWEV) }),
      worn('cursed-head', 1, { flags: flagsHex(OCURSE) }),
      // 대조군 — 자격이 있는 착용품은 같은 사망에서 실제로 바닥으로 간다.
      worn('boots', 9),
    ])

    ctx.seams.firePlayerDeath(ctx.dead, ctx.room, NOW)

    expect(ctx.room.items.map((item) => item.instanceId)).toEqual(['drop:boots', 'floor-0'])
    const inventory = ctx.liveRegistry.get(CHARACTER_ID)?.inventory ?? []
    expect(idsOf(inventory)).toEqual(['quest-weapon', 'onewev-body', 'cursed-head'])
    expect(inventory.every((doc) => doc.equipped)).toBe(true)
  })

  it('부활 전투상태의 armor·thaco는 낙하 뒤 장비로 계산된다', () => {
    const ctx = setup()

    ctx.seams.firePlayerDeath(ctx.dead, ctx.room, NOW, killerOf())

    const revived = ctx.liveRegistry.get(CHARACTER_ID)!
    const expected = assemblePlayerCombatState(
      revived,
      composeCharacterFlags(revived.character, NOW),
    )
    const next = ctx.combatRegistry.get(CHARACTER_ID)!
    expect(next.armor).toBe(expected.armor)
    expect(next.thaco).toBe(expected.thaco)
    expect(next.weapon).toBeNull()
    // 낙하 전 장비(armor 25·무기 보정 3)로 계산한 값과 실제로 달라졌다.
    expect(next.armor).not.toBe(ctx.dead.armor)
    expect(next.thaco).not.toBe(ctx.dead.thaco)
  })

  it('부활 전투상태는 풀회복 hp·mp와 사망 전 nextAttackAt·nextCastAt·charmList를 갖는다', () => {
    const ctx = setup()
    const deadSnapshot = { ...ctx.dead }

    ctx.seams.firePlayerDeath(ctx.dead, ctx.room, NOW, killerOf())

    const next = ctx.combatRegistry.get(CHARACTER_ID)!
    expect(next.hpCurrent).toBe(resolveHpMax(ctx.seed))
    expect(next.mpCurrent).toBe(resolveMpMax(ctx.seed))
    expect(next.nextAttackAt).toBe(777)
    expect(next.nextCastAt).toBe(888)
    // 매혹 목록은 접속 단위라 사망으로 지워지지 않는다(원본 extr) — toCarry 이월로 이어받는다.
    expect(next.charmList).toEqual(['고블린'])
    // 인자 dead는 바꾸지 않는다.
    expect(ctx.dead).toEqual(deadSnapshot)
  })

  it('바닥 문서는 markObjectDeleted, 내린 문서는 markObjectDirty로 문서마다 1회 마킹된다', () => {
    const ctx = setup()

    ctx.seams.firePlayerDeath(ctx.dead, ctx.room, NOW, killerOf())

    expect(ctx.markObjectDeleted.mock.calls).toEqual([['weapon']])
    const inventory = ctx.liveRegistry.get(CHARACTER_ID)?.inventory ?? []
    const head = inventory.find((doc) => doc._id === 'head')
    const body = inventory.find((doc) => doc._id === 'body')
    // 슬롯 오름차순(body 0 → head 1)이고, 마킹 문서는 내린 뒤의 라이브 문서다.
    expect(ctx.markObjectDirty.mock.calls).toEqual([[body], [head]])
  })

  it('markObjectDirty가 markObjectDeleted보다 먼저 불리고 둘 다 markCharacterDirty 뒤다', () => {
    const ctx = setup()

    ctx.seams.firePlayerDeath(ctx.dead, ctx.room, NOW, killerOf())

    const character = ctx.markCharacterDirty.mock.invocationCallOrder[0]!
    const dirty = ctx.markObjectDirty.mock.invocationCallOrder
    const deleted = ctx.markObjectDeleted.mock.invocationCallOrder
    expect(dirty.length).toBe(2)
    expect(deleted.length).toBe(1)
    expect(Math.min(...dirty)).toBeGreaterThan(character)
    expect(Math.min(...deleted)).toBeGreaterThan(Math.max(...dirty))
  })

  it('바닥 투입은 점유 이동(onRoomLeft)보다 먼저 일어난다', () => {
    const ctx = setup()

    ctx.seams.firePlayerDeath(ctx.dead, ctx.room, NOW)

    // onRoomLeft 시점에 이미 기존 1 + 낙하 3이 바닥에 있다.
    expect(ctx.itemsAtLeft).toEqual([4])
  })

  it('준비 단계 계획이 던지면 로그 1건 후 장비 처리 없이 부활이 완료된다', () => {
    const inventory = baseInventory()
    const ctx = setup(inventory)
    vi.mocked(planDeathEquipmentDrop).mockImplementationOnce(() => {
      throw new Error('계획 실패')
    })

    ctx.seams.firePlayerDeath(ctx.dead, ctx.room, NOW, killerOf())

    expect(ctx.logger.error).toHaveBeenCalledTimes(1)
    expect(ctx.logger.error).toHaveBeenCalledWith(
      expect.objectContaining({
        step: 'prepareDeathDrops',
        characterId: CHARACTER_ID,
        roomId: DEATH_ROOM_ID,
      }),
      expect.any(String),
    )
    // 삼킨 예외가 주입한 계획 실패다 — 다른 단계의 실패가 섞이지 않았다.
    const logged: unknown = ctx.logger.error.mock.calls[0]?.[0]
    const err: unknown =
      typeof logged === 'object' && logged !== null && 'err' in logged ? logged.err : undefined
    expect(err).toEqual(new Error('계획 실패'))
    expect(ctx.room.items).toEqual([ctx.existing])
    const revived = ctx.liveRegistry.get(CHARACTER_ID)!
    expect(revived.inventory).toEqual(inventory)
    expect(revived.character.currentRoom).toBe(REVIVE_ROOM_ID)
    expect(ctx.reviveRoom.occupants.has(CHARACTER_ID)).toBe(true)
    expect(ctx.combatRegistry.get(CHARACTER_ID)?.hpCurrent).toBe(resolveHpMax(ctx.seed))
    expect(ctx.markObjectDirty).not.toHaveBeenCalled()
    expect(ctx.markObjectDeleted).not.toHaveBeenCalled()
  })

  it('부활 전투상태 재조립이 던지면 로그 1건 후 사망 전 파생 값으로 폴백하고 부활이 완료된다', () => {
    const ctx = setup()
    vi.mocked(assemblePlayerCombatState).mockImplementationOnce(() => {
      throw new RangeError('조립 실패')
    })

    ctx.seams.firePlayerDeath(ctx.dead, ctx.room, NOW, killerOf())

    expect(ctx.logger.error).toHaveBeenCalledTimes(1)
    expect(ctx.logger.error).toHaveBeenCalledWith(
      expect.objectContaining({
        step: 'assembleRevivedCombat',
        characterId: CHARACTER_ID,
        roomId: DEATH_ROOM_ID,
      }),
      expect.any(String),
    )
    const revived = ctx.liveRegistry.get(CHARACTER_ID)!
    expect(ctx.combatRegistry.get(CHARACTER_ID)).toEqual({
      ...ctx.dead,
      hpCurrent: resolveHpMax(ctx.seed),
      mpCurrent: resolveMpMax(ctx.seed),
      flags: composeCharacterFlags(revived.character, NOW),
    })
    // I4 — 점유·라이브 currentRoom은 부활 방이고, 장비 낙하는 그대로 진행된다.
    expect(revived.character.currentRoom).toBe(REVIVE_ROOM_ID)
    expect(ctx.reviveRoom.occupants.has(CHARACTER_ID)).toBe(true)
    expect(ctx.room.occupants.has(CHARACTER_ID)).toBe(false)
    expect(ctx.room.items.map((item) => item.instanceId)).toEqual(['drop:weapon', 'floor-0'])
    expect(ctx.markObjectDeleted.mock.calls).toEqual([['weapon']])
  })

  it('placeDeathDrops가 던지면 markObjectDeleted를 부르지 않고 부활은 완료된다', () => {
    const ctx = setup()
    // 동결 배열의 push는 TypeError를 던진다 — 바닥 투입 단계만 실패시킨다.
    Object.freeze(ctx.room.items)

    ctx.seams.firePlayerDeath(ctx.dead, ctx.room, NOW, killerOf())

    expect(ctx.logger.error).toHaveBeenCalledTimes(1)
    expect(ctx.logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ step: 'placeDeathDrops', characterId: CHARACTER_ID }),
      expect.any(String),
    )
    expect(ctx.markObjectDeleted).not.toHaveBeenCalled()
    expect(ctx.markObjectDirty).toHaveBeenCalledTimes(2)
    expect(ctx.reviveRoom.occupants.has(CHARACTER_ID)).toBe(true)
    expect(ctx.liveRegistry.get(CHARACTER_ID)?.character.currentRoom).toBe(REVIVE_ROOM_ID)
    expect(ctx.combatRegistry.get(CHARACTER_ID)?.hpCurrent).toBe(resolveHpMax(ctx.seed))
  })

  it('한 문서의 마킹이 던져도 나머지 문서 마킹과 부활이 계속된다', () => {
    const ctx = setup()
    ctx.markObjectDirty.mockImplementationOnce(() => {
      throw new Error('마킹 실패')
    })
    ctx.markObjectDeleted.mockImplementationOnce(() => {
      throw new Error('툼스톤 실패')
    })

    ctx.seams.firePlayerDeath(ctx.dead, ctx.room, NOW, killerOf())

    expect(ctx.markObjectDirty).toHaveBeenCalledTimes(2)
    expect(ctx.markObjectDeleted).toHaveBeenCalledTimes(1)
    expect(ctx.logger.error).toHaveBeenCalledTimes(2)
    expect(ctx.logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ step: 'markObjectDirty', objectId: 'body' }),
      expect.any(String),
    )
    expect(ctx.logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ step: 'markObjectDeleted', objectId: 'weapon' }),
      expect.any(String),
    )
    expect(ctx.reviveRoom.occupants.has(CHARACTER_ID)).toBe(true)
    expect(ctx.combatRegistry.get(CHARACTER_ID)?.hpCurrent).toBe(resolveHpMax(ctx.seed))
  })

  it('같은 사망자로 seam을 다시 불러도 바닥 아이템이 다시 생기지 않는다', () => {
    const ctx = setup()

    ctx.seams.firePlayerDeath(ctx.dead, ctx.room, NOW)
    const afterFirst = [...ctx.room.items]
    ctx.seams.firePlayerDeath(ctx.dead, ctx.room, NOW)

    expect(ctx.room.items).toEqual(afterFirst)
    expect(ctx.markObjectDeleted).toHaveBeenCalledTimes(3)
  })
})

describe('firePlayerDeath — 장비 낙하 이름 순서 삽입(D9)', () => {
  it('낙하 바닥 아이템을 낙하 순서대로 하나씩 (이름, adjustment) 순서 자리에 넣는다', () => {
    const ctx = setup([
      worn('w', WIELD_SLOT, { name: '장검' }),
      worn('b', 0, { name: '갑옷' }),
      worn('h', 1, { name: '투구' }),
    ])
    ctx.room.items.push(makeItem('floor-1', '방패'))

    ctx.seams.firePlayerDeath(ctx.dead, ctx.room, NOW)

    // 바닥 [먼지, 방패]에 장검 → 끝, 갑옷 → 맨 앞, 투구 → 끝.
    expect(ctx.room.items.map((item) => item.name)).toEqual([
      '갑옷',
      '먼지',
      '방패',
      '장검',
      '투구',
    ])
    expect(ctx.logger.error).not.toHaveBeenCalled()
  })
})
