import { afterEach, describe, it, expect, vi } from 'vitest'
import { resolveHpMax, resolveMpMax, type Character, type ObjectInstance } from 'shared'
import { assembleDeathSeams } from './assembleDeathSeams.js'
import { makeCreature, makeItem, makeRoom, roomFlags } from '../world/roomFixtures.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { buildSpawnTemplateIndex, createInstanceIdAllocator } from '../world/spawn.js'
import { createCreatureLedgers } from '../combat/creatureLedgers.js'
import { createCombatRegistry } from '../combat/combatRegistry.js'
import { accumulateDamage } from '../combat/enmity.js'
import { assemblePlayerCombatState } from '../combat/assemblePlayerCombatState.js'
import { composeCharacterFlags } from '../character/flags.js'
import { WIELD_SLOT } from '../items/taxonomy.js'
import { RSUVIV } from '../world/moveGates.js'
import { F_ISSET, OPERM2, OTEMPP } from '../world/hexFlags.js'

/**
 * firePvpDeath — 사람에게 죽은 플레이어의 사망 seam(스펙 §3.4, D8·D9, 오라클 `creature.c` `die()` PLAYER 분기).
 *
 * 기존 `firePlayerDeath`와 준비·확정을 공유하고 세 가지만 다르다: (1) 전투상태 hp·mp를 얹은 문서에
 * `killedBy: 'player'` 사망 규칙(경험치 무손실·hp 풀·mp 하한), (2) 장비 낙하 원인 `'player'`, (3) `forgetEnemy`
 * 미호출. 라이브·전투 레지스트리·원장은 실제 구현을 쓴다.
 */

const VICTIM_ID = 'char-1'
const KILLER_ID = 'char-2'
const DEATH_ROOM_ID = 50
const REVIVE_ROOM_ID = 1008
const NOW = 500

function worn(id: string, slot: number, overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({ _id: id, name: id, equipped: true, slot, ...overrides })
}

/** 무기·몸·머리 착용품과 비착용 소지품. */
function baseInventory(): ObjectInstance[] {
  return [
    makeObjectInstance({ _id: 'pouch', name: 'pouch' }),
    worn('head', 1, { armor: 5 }),
    worn('weapon', WIELD_SLOT, { adjustment: 3, ndice: 1, sdice: 6 }),
    worn('body', 0, { armor: 20 }),
  ]
}

/** 라이브 문서 mp(docMp)와 전투상태 mp(combatMp)를 따로 줄 수 있는 사망 장면. */
function setup(
  opts: {
    docMp?: number
    combatMp?: number
    roomFlags?: number[]
    charmedPlayers?: readonly string[]
    charmedUntil?: number
  } = {},
) {
  const liveRegistry = createLiveCharacterRegistry()
  const combatRegistry = createCombatRegistry()
  const ledgers = createCreatureLedgers()
  const logger = { error: vi.fn() }
  const markCharacterDirty = vi.fn()
  const onRoomLeft = vi.fn()
  const onRoomEntered = vi.fn()
  const reviveRoom = makeRoom({ roomId: REVIVE_ROOM_ID, name: '부활의 방' })
  const existing = makeItem('floor-0', '먼지')
  const monster = makeCreature(`${DEATH_ROOM_ID}:c0`, '몹A', { enemies: [VICTIM_ID] })
  accumulateDamage(ledgers.for(monster.instanceId), VICTIM_ID, 4)
  const room = makeRoom({
    roomId: DEATH_ROOM_ID,
    items: [existing],
    creatures: [monster],
    occupants: new Set([VICTIM_ID, KILLER_ID]),
    ...(opts.roomFlags !== undefined && { flags: opts.roomFlags }),
  })

  const seams = assembleDeathSeams({
    liveRegistry,
    ledgers,
    markCharacterDirty,
    creatureDeathDeps: {
      templates: buildSpawnTemplateIndex([]),
      alloc: createInstanceIdAllocator(),
    },
    logger,
    playerDeathDeps: {
      resolveRoom: (roomId) => (roomId === REVIVE_ROOM_ID ? reviveRoom : undefined),
      combatRegistry,
      onRoomEntered,
      onRoomLeft,
      markObjectDirty: vi.fn(),
      markObjectDeleted: vi.fn(),
    },
  })

  const inventory = baseInventory()
  const seed: Character = makeCharacter({
    _id: VICTIM_ID,
    class: 1,
    level: 15,
    experience: 100_000,
    currentRoom: DEATH_ROOM_ID,
    mpCurrent: opts.docMp ?? 0,
  })
  liveRegistry.register({ character: seed, inventory })
  const dead = assemblePlayerCombatState(
    { character: seed, inventory },
    composeCharacterFlags(seed, NOW),
    {
      hpCurrent: -3,
      mpCurrent: opts.combatMp ?? 0,
      nextAttackAt: 0,
      nextCastAt: 0,
      charmList: [],
      charmedPlayers: opts.charmedPlayers ?? [],
      charmedUntil: opts.charmedUntil ?? 0,
    },
  )
  combatRegistry.register(dead)

  return {
    liveRegistry,
    combatRegistry,
    ledgers,
    logger,
    markCharacterDirty,
    onRoomLeft,
    onRoomEntered,
    reviveRoom,
    room,
    existing,
    monster,
    seed,
    inventory,
    dead,
    seams,
  }
}

const mpFloorOf = (char: Character): number => Math.trunc(resolveMpMax(char) / 10)

afterEach(() => {
  vi.clearAllMocks()
})

describe('firePvpDeath — 부활 규칙(스펙 §3.4-1, D9)', () => {
  it('부활 mp는 라이브 문서 mp가 아니라 전투상태 mp로 max(현재, trunc(최대/10))를 계산한다', () => {
    // 문서 mp는 0이지만 전투상태 mp가 하한보다 크다 — 전투상태 값이 남아야 한다.
    const probe = makeCharacter({ class: 1, level: 15 })
    const combatMp = mpFloorOf(probe) + 2
    const ctx = setup({ docMp: 0, combatMp })

    ctx.seams.firePvpDeath(ctx.dead, ctx.room, NOW, KILLER_ID)

    expect(ctx.liveRegistry.get(VICTIM_ID)?.character.mpCurrent).toBe(combatMp)
    expect(ctx.combatRegistry.get(VICTIM_ID)?.mpCurrent).toBe(combatMp)
  })

  it('전투상태 mp가 하한보다 작으면 문서 mp가 커도 trunc(최대/10)이다', () => {
    const probe = makeCharacter({ class: 1, level: 15 })
    const floor = mpFloorOf(probe)
    expect(floor).toBeGreaterThan(0)
    const ctx = setup({ docMp: floor + 5, combatMp: 0 })

    ctx.seams.firePvpDeath(ctx.dead, ctx.room, NOW, KILLER_ID)

    expect(ctx.liveRegistry.get(VICTIM_ID)?.character.mpCurrent).toBe(floor)
    expect(ctx.combatRegistry.get(VICTIM_ID)?.mpCurrent).toBe(floor)
  })

  it('경험치는 그대로, hp는 최대치이며 부활 방으로 옮긴다', () => {
    const ctx = setup()

    ctx.seams.firePvpDeath(ctx.dead, ctx.room, NOW, KILLER_ID)

    const revived = ctx.liveRegistry.get(VICTIM_ID)!.character
    expect(revived.experience).toBe(100_000)
    expect(revived.hpCurrent).toBe(resolveHpMax(ctx.seed))
    expect(revived.currentRoom).toBe(REVIVE_ROOM_ID)
    expect(ctx.combatRegistry.get(VICTIM_ID)?.hpCurrent).toBe(resolveHpMax(ctx.seed))
    expect(ctx.room.occupants.has(VICTIM_ID)).toBe(false)
    expect(ctx.reviveRoom.occupants.has(VICTIM_ID)).toBe(true)
    expect(ctx.onRoomLeft).toHaveBeenCalledTimes(1)
    expect(ctx.onRoomEntered).toHaveBeenCalledTimes(1)
  })

  it('라이브 문서를 markCharacterDirty로 1회 마킹하고 로그를 남기지 않는다', () => {
    const ctx = setup()

    ctx.seams.firePvpDeath(ctx.dead, ctx.room, NOW, KILLER_ID)

    const revived = ctx.liveRegistry.get(VICTIM_ID)!.character
    expect(ctx.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(ctx.markCharacterDirty).toHaveBeenCalledWith(VICTIM_ID, revived)
    expect(ctx.logger.error).not.toHaveBeenCalled()
  })

  it('인자 dead를 바꾸지 않는다', () => {
    const ctx = setup()
    const snapshot = { ...ctx.dead }

    ctx.seams.firePvpDeath(ctx.dead, ctx.room, NOW, KILLER_ID)

    expect(ctx.dead).toEqual(snapshot)
  })
})

describe('firePvpDeath — 장비 낙하(스펙 §3.4-2)', () => {
  it('착용품이 모두 사망한 방 바닥으로 가고 temp_perm은 무기뿐이다', () => {
    const ctx = setup()

    ctx.seams.firePvpDeath(ctx.dead, ctx.room, NOW, KILLER_ID)

    const ids = ctx.room.items.map((item) => item.instanceId)
    expect(ids).toEqual(
      expect.arrayContaining(['floor-0', 'drop:weapon', 'drop:body', 'drop:head']),
    )
    expect(ids).toHaveLength(4)
    const byId = new Map(ctx.room.items.map((item) => [item.instanceId, item]))
    expect(F_ISSET(byId.get('drop:weapon')!.flags, OTEMPP)).toBe(true)
    expect(F_ISSET(byId.get('drop:weapon')!.flags, OPERM2)).toBe(true)
    expect(F_ISSET(byId.get('drop:body')!.flags, OTEMPP)).toBe(false)
    expect(F_ISSET(byId.get('drop:head')!.flags, OTEMPP)).toBe(false)
    expect(ctx.liveRegistry.get(VICTIM_ID)?.inventory.map((doc) => doc._id)).toEqual(['pouch'])
  })

  it('RSUVIV 방이면 장비와 바닥을 바꾸지 않는다', () => {
    const ctx = setup({ roomFlags: roomFlags(RSUVIV) })

    ctx.seams.firePvpDeath(ctx.dead, ctx.room, NOW, KILLER_ID)

    expect(ctx.room.items).toEqual([ctx.existing])
    expect(ctx.liveRegistry.get(VICTIM_ID)?.inventory).toEqual(ctx.inventory)
  })
})

describe('firePvpDeath — 적 목록 유지(스펙 §3.4-3)', () => {
  it('forgetEnemy를 부르지 않는다 — 같은 방 몬스터의 enemies·원장 항목이 남는다', () => {
    const ctx = setup()

    ctx.seams.firePvpDeath(ctx.dead, ctx.room, NOW, KILLER_ID)

    expect(ctx.monster.enemies).toEqual([VICTIM_ID])
    expect(ctx.ledgers.for(ctx.monster.instanceId).get(VICTIM_ID)).toBe(4)
  })
})

describe('firePvpDeath — 격리 로그', () => {
  it('격리 단계가 던지면 로그 context에 killerId를 싣는다', () => {
    const ctx = setup()
    ctx.markCharacterDirty.mockImplementationOnce(() => {
      throw new Error('마킹 실패')
    })

    ctx.seams.firePvpDeath(ctx.dead, ctx.room, NOW, KILLER_ID)

    expect(ctx.logger.error).toHaveBeenCalledTimes(1)
    expect(ctx.logger.error).toHaveBeenCalledWith(
      expect.objectContaining({
        step: 'markCharacterDirty',
        characterId: VICTIM_ID,
        roomId: DEATH_ROOM_ID,
        killerId: KILLER_ID,
      }),
      expect.any(String),
    )
  })

  it('선행 조건 실패(라이브 엔트리 없음) 로그에도 killerId를 싣는다', () => {
    const ctx = setup()
    const empty = createLiveCharacterRegistry()
    const seams = assembleDeathSeams({
      liveRegistry: empty,
      ledgers: ctx.ledgers,
      markCharacterDirty: ctx.markCharacterDirty,
      creatureDeathDeps: {
        templates: buildSpawnTemplateIndex([]),
        alloc: createInstanceIdAllocator(),
      },
      logger: ctx.logger,
      playerDeathDeps: {
        resolveRoom: () => ctx.reviveRoom,
        combatRegistry: ctx.combatRegistry,
        onRoomEntered: vi.fn(),
        onRoomLeft: vi.fn(),
        markObjectDirty: vi.fn(),
        markObjectDeleted: vi.fn(),
      },
    })

    seams.firePvpDeath(ctx.dead, ctx.room, NOW, KILLER_ID)

    expect(ctx.logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ characterId: VICTIM_ID, killerId: KILLER_ID }),
      expect.any(String),
    )
    expect(ctx.markCharacterDirty).not.toHaveBeenCalled()
  })
})

describe('플레이어 매혹 carry — 사망 부활을 건넌다', () => {
  const CHARMED = ['char-3', 'char-4'] as const
  const UNTIL = NOW + 600

  it('firePvpDeath 부활 뒤에도 charmedUntil·charmedPlayers가 남는다(원본 die() PLAYER 분기는 PCHARM·매혹 목록을 지우지 않는다, creature.c:371-526)', () => {
    const ctx = setup({ charmedPlayers: CHARMED, charmedUntil: UNTIL })

    ctx.seams.firePvpDeath(ctx.dead, ctx.room, NOW, KILLER_ID)

    const revived = ctx.combatRegistry.get(VICTIM_ID)
    expect(revived).not.toBe(ctx.dead)
    expect(revived?.charmedUntil).toBe(UNTIL)
    expect(revived?.charmedPlayers).toEqual(CHARMED)
  })

  it('몬스터 사망(firePlayerDeath) 부활 뒤에도 charmedUntil·charmedPlayers가 남는다(creature.c:371-526)', () => {
    const ctx = setup({ charmedPlayers: CHARMED, charmedUntil: UNTIL })

    ctx.seams.firePlayerDeath(ctx.dead, ctx.room, NOW, ctx.monster)

    const revived = ctx.combatRegistry.get(VICTIM_ID)
    expect(revived).not.toBe(ctx.dead)
    expect(revived?.charmedUntil).toBe(UNTIL)
    expect(revived?.charmedPlayers).toEqual(CHARMED)
  })
})
