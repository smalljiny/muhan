import { describe, it, expect, expectTypeOf, vi } from 'vitest'
import {
  resolveHpMax,
  resolveMpMax,
  type Character,
  type CreatureInstance,
  type ObjectInstance,
  type RoomNode,
} from 'shared'
import { assembleDeathSeams, type DeathSeamDeps } from './assembleDeathSeams.js'
import { makeCreature, makeItem, makeRoom } from '../world/roomFixtures.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { buildSpawnTemplateIndex, createInstanceIdAllocator } from '../world/spawn.js'
import { createCreatureLedgers } from '../combat/creatureLedgers.js'
import { accumulateDamage } from '../combat/enmity.js'
import type { PlayerCombatState } from '../combat/playerState.js'
import { assemblePlayerCombatState } from '../combat/assemblePlayerCombatState.js'
import { composeCharacterFlags } from '../character/flags.js'
import { createCombatRegistry } from '../combat/combatRegistry.js'
import type { MoveActor } from '../world/moveTypes.js'
import { INDEFINITE_UNTIL } from '../combat/statusEffects.js'
import { F_ISSET, F_SET, MTRADE, PBLIND, PDISEA, PPOISN } from '../world/hexFlags.js'

/**
 * 사망 seam 조립기 테스트.
 *
 * 이 조립기는 보상 산술을 담당하지 않는다 — 분배는 `distributeCreatureDeath`, 방 제거·리스폰
 * 타이머는 `onCreatureDeath`가 담당한다. 그래서 여기서 고정하는 것은 **연결 순서와 라이브 반영**이다:
 * 원장을 읽은 뒤에 버리는가, 기여자 경험치·성향이 레지스트리에 실제로 남는가, 등록 전투상태 성향이
 * 같은 객체에 맞춰지는가, 드롭이 방 바닥에 오라클 순서로 한 번만 들어가는가(#196).
 *
 * 원장·레지스트리·몬스터 사망 deps는 mock이 아니라 실제 구현을 쓴다(관측만 spy로 얹는다) — mock으로
 * 갈아끼우면 "원장을 먼저 버려도 통과하는" 테스트가 되어 순서 회귀를 못 잡는다.
 */

/** 사망 몬스터 픽스처 — exp 100, hpmax 10이라 데미지 10이면 보상이 정확히 100이다. */
function makeDead(overrides: Partial<CreatureInstance> = {}): CreatureInstance {
  return makeCreature('50:c0', '고정몹', {
    hpmax: 10,
    hpcur: 0,
    experience: 100,
    alignment: 0,
    ...overrides,
  })
}

interface SetupOptions {
  readonly onCreatureDeathAwards?: (ids: readonly string[]) => void
  /** `resolveRoom`이 찾을 수 있는 방. 기본은 부활 방(1008) 하나다. */
  readonly rooms?: readonly RoomNode[]
}

function setup(options: SetupOptions = {}) {
  const liveRegistry = createLiveCharacterRegistry()
  const ledgers = createCreatureLedgers()
  const combatRegistry = createCombatRegistry()
  const markCharacterDirty = vi.fn()
  const logger = { error: vi.fn() }
  const register = vi.spyOn(liveRegistry, 'register')
  const discard = vi.spyOn(ledgers, 'discard')
  const combatRegister = vi.spyOn(combatRegistry, 'register')

  const reviveRoom = makeRoom({ roomId: 1008, name: '부활의 방' })
  const rooms = new Map<number, RoomNode>(
    (options.rooms ?? [reviveRoom]).map((room) => [room.roomId, room]),
  )

  // 훅 호출 순서와 그 시점의 점유 여부를 함께 기록한다 — 점유 이동과 훅의 상대 순서까지 고정한다.
  const calls: string[] = []
  const onRoomLeft = vi.fn((room: RoomNode, actor: MoveActor) => {
    calls.push(
      `left:${room.roomId}:${actor.currentRoomId}:${room.occupants.has(actor.characterId)}`,
    )
  })
  const onRoomEntered = vi.fn((room: RoomNode, actor: MoveActor) => {
    calls.push(
      `entered:${room.roomId}:${actor.currentRoomId}:${room.occupants.has(actor.characterId)}`,
    )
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
    onCreatureDeathAwards: options.onCreatureDeathAwards,
    playerDeathDeps: {
      resolveRoom: (roomId) => rooms.get(roomId),
      combatRegistry,
      onRoomEntered,
      onRoomLeft,
      markObjectDirty: vi.fn(),
      markObjectDeleted: vi.fn(),
    },
  })

  return {
    liveRegistry,
    ledgers,
    combatRegistry,
    markCharacterDirty,
    logger,
    register,
    discard,
    combatRegister,
    reviveRoom,
    calls,
    onRoomEntered,
    onRoomLeft,
    seams,
  }
}

/**
 * 라이브 엔트리를 등록한다. 인벤토리를 인자로 받는 것이 load-bearing이다 — 항상 빈 배열로 등록하면
 * 조립기가 교체 등록에서 인벤을 통째로 떨어뜨려도 테스트가 통과한다(그 회귀는 조용하고, 진입에서
 * 1회 로드한 인벤을 되돌릴 경로가 이 토픽에 없다).
 */
function place(
  liveRegistry: ReturnType<typeof createLiveCharacterRegistry>,
  character: Character,
  inventory: readonly ObjectInstance[] = [],
): void {
  liveRegistry.register({ character, inventory })
}

describe('assembleDeathSeams — fireCreatureDeath 경험치 적립', () => {
  it('단독 기여자에게 award.exp를 적립하고 register·markCharacterDirty를 각 1회 호출한다', () => {
    const ctx = setup()
    place(ctx.liveRegistry, makeCharacter({ _id: 'char-1', experience: 30 }))
    ctx.register.mockClear() // 시드 등록은 계수에서 제외한다.

    const dead = makeDead({ enemies: ['char-1'] })
    const room = makeRoom({ roomId: 50, creatures: [dead] })
    accumulateDamage(ctx.ledgers.for(dead.instanceId), 'char-1', 10) // 전체 hpmax → exp 100 전액.

    ctx.seams.fireCreatureDeath(dead, room, 500)

    expect(ctx.liveRegistry.get('char-1')?.character.experience).toBe(130)
    expect(ctx.register).toHaveBeenCalledTimes(1)
    expect(ctx.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(ctx.markCharacterDirty).toHaveBeenCalledWith(
      'char-1',
      expect.objectContaining({ experience: 130 }),
    )
  })

  it('기여자 2명(그룹킬)에게 모두 적립한다', () => {
    const ctx = setup()
    place(ctx.liveRegistry, makeCharacter({ _id: 'char-1', experience: 0 }))
    place(ctx.liveRegistry, makeCharacter({ _id: 'char-2', name: '타이', experience: 0 }))

    const dead = makeDead({ enemies: ['char-1', 'char-2'] })
    const room = makeRoom({ roomId: 50, creatures: [dead] })
    const ledger = ctx.ledgers.for(dead.instanceId)
    accumulateDamage(ledger, 'char-1', 5)
    accumulateDamage(ledger, 'char-2', 5)

    ctx.seams.fireCreatureDeath(dead, room, 500)

    // expdiv = 100*5/10 = 50, 그룹킬 보너스 exp/10 = 10 → 60(몬스터 exp 캡 100 미만).
    expect(ctx.liveRegistry.get('char-1')?.character.experience).toBe(60)
    expect(ctx.liveRegistry.get('char-2')?.character.experience).toBe(60)
    expect(ctx.markCharacterDirty).toHaveBeenCalledTimes(2)
  })

  it('미등록 기여자는 예외 없이 건너뛰고 등록된 기여자만 적립한다', () => {
    const ctx = setup()
    place(ctx.liveRegistry, makeCharacter({ _id: 'char-1', experience: 0 }))

    const dead = makeDead({ enemies: ['char-gone', 'char-1'] })
    const room = makeRoom({ roomId: 50, creatures: [dead] })
    const ledger = ctx.ledgers.for(dead.instanceId)
    accumulateDamage(ledger, 'char-gone', 5)
    accumulateDamage(ledger, 'char-1', 5)

    expect(() => ctx.seams.fireCreatureDeath(dead, room, 500)).not.toThrow()

    expect(ctx.liveRegistry.get('char-1')?.character.experience).toBe(60)
    expect(ctx.liveRegistry.has('char-gone')).toBe(false)
    expect(ctx.markCharacterDirty).toHaveBeenCalledTimes(1)
  })

  it('라이브 캐릭터를 in-place로 변형하지 않고 새 문서로 교체 등록한다', () => {
    const ctx = setup()
    const seed = makeCharacter({ _id: 'char-1', experience: 30 })
    place(ctx.liveRegistry, seed)

    const dead = makeDead({ enemies: ['char-1'] })
    const room = makeRoom({ roomId: 50, creatures: [dead] })
    accumulateDamage(ctx.ledgers.for(dead.instanceId), 'char-1', 10)

    ctx.seams.fireCreatureDeath(dead, room, 500)

    expect(seed.experience).toBe(30) // 원본 문서는 그대로다.
    expect(ctx.liveRegistry.get('char-1')?.character).not.toBe(seed)
  })
})

describe('assembleDeathSeams — fireCreatureDeath 방·원장 처리', () => {
  it('죽은 몬스터를 room.creatures에서 제거한다', () => {
    const ctx = setup()
    const dead = makeDead({ enemies: [] })
    const survivor = makeCreature('50:c1', '살아있는몹')
    const room = makeRoom({ roomId: 50, creatures: [dead, survivor] })

    ctx.seams.fireCreatureDeath(dead, room, 500)

    expect(room.creatures).toEqual([survivor])
  })

  it('원장을 폐기해 이후 같은 instanceId 조회가 빈 원장이다', () => {
    const ctx = setup()
    place(ctx.liveRegistry, makeCharacter({ _id: 'char-1' }))
    const dead = makeDead({ enemies: ['char-1'] })
    const room = makeRoom({ roomId: 50, creatures: [dead] })
    accumulateDamage(ctx.ledgers.for(dead.instanceId), 'char-1', 10)

    ctx.seams.fireCreatureDeath(dead, room, 500)

    expect(ctx.discard).toHaveBeenCalledWith('50:c0')
    expect(ctx.ledgers.for('50:c0').size).toBe(0)
  })

  it('교체 등록이 기여자의 인벤토리를 보존한다', () => {
    // 조립기가 새 LiveCharacter를 만들어 register하므로 인벤을 옮기지 않으면 통째로 사라진다.
    // 진입에서 1회 로드한 인벤을 되돌릴 경로가 이 토픽에 없어 그 회귀는 조용하고 복구 불가다.
    const ctx = setup()
    const carried = makeObjectInstance({ _id: 'inv-1', objnum: 200 })
    place(ctx.liveRegistry, makeCharacter({ _id: 'char-1', experience: 0 }), [carried])
    const dead = makeDead({ enemies: ['char-1'] })
    const room = makeRoom({ roomId: 50, creatures: [dead] })
    accumulateDamage(ctx.ledgers.for(dead.instanceId), 'char-1', 10)

    ctx.seams.fireCreatureDeath(dead, room, 500)

    const after = ctx.liveRegistry.get('char-1')
    expect(after?.character.experience).toBe(100) // 적립이 실제로 일어난 상태에서 확인한다.
    expect(after?.inventory).toEqual([carried])
  })

  it('원장을 폐기하기 전에 보상을 계산한다(순서 회귀 가드)', () => {
    const ctx = setup()
    place(ctx.liveRegistry, makeCharacter({ _id: 'char-1', experience: 0 }))
    const dead = makeDead({ enemies: ['char-1'] })
    const room = makeRoom({ roomId: 50, creatures: [dead] })
    accumulateDamage(ctx.ledgers.for(dead.instanceId), 'char-1', 10)

    ctx.seams.fireCreatureDeath(dead, room, 500)

    // 폐기가 먼저면 원장이 비어 기여자 자체가 사라지고 보상이 0이 된다. `> 0`이 아니라 정확값을
    // 단언한다 — 약한 단언은 순서가 아닌 다른 회귀(분배 비율 변화)를 통과시킨다.
    expect(ctx.liveRegistry.get('char-1')?.character.experience).toBe(100)
  })
})

describe('assembleDeathSeams — fireCreatureDeath 경험치 수령자 관찰자(D11)', () => {
  /** 라이브 기여자 2명 + 미등록 기여자 1명이 같은 몬스터를 나눠 잡은 상태를 만든다. */
  function seedGroupKill(ctx: ReturnType<typeof setup>) {
    place(ctx.liveRegistry, makeCharacter({ _id: 'char-1', experience: 0 }))
    place(ctx.liveRegistry, makeCharacter({ _id: 'char-2', name: '타이', experience: 0 }))
    const dead = makeDead({ enemies: ['char-1', 'char-gone', 'char-2'] })
    const room = makeRoom({ roomId: 50, creatures: [dead] })
    const ledger = ctx.ledgers.for(dead.instanceId)
    accumulateDamage(ledger, 'char-1', 3)
    accumulateDamage(ledger, 'char-gone', 3)
    accumulateDamage(ledger, 'char-2', 4)
    return { dead, room }
  }

  it('실제로 적립된 라이브 기여자 id만 1회 넘긴다 — 미등록 기여자는 빠진다', () => {
    const observer = vi.fn<(ids: readonly string[]) => void>()
    const ctx = setup({ onCreatureDeathAwards: observer })
    const { dead, room } = seedGroupKill(ctx)

    ctx.seams.fireCreatureDeath(dead, room, 500)

    expect(observer).toHaveBeenCalledTimes(1)
    const [ids] = observer.mock.calls[0] ?? []
    expect([...(ids ?? [])].sort()).toEqual(['char-1', 'char-2'])
  })

  it('관찰자 호출 시점에 수령자 경험치가 이미 레지스트리에 적립돼 있다', () => {
    const seen: Record<string, number | undefined> = {}
    const ctx = setup({
      onCreatureDeathAwards: (ids) => {
        for (const id of ids) seen[id] = ctx.liveRegistry.get(id)?.character.experience
      },
    })
    const { dead, room } = seedGroupKill(ctx)

    ctx.seams.fireCreatureDeath(dead, room, 500)

    // 관찰 시점 값이 최종 값과 같고 0보다 크다 — 적립이 관찰자보다 먼저 끝났다.
    expect(seen['char-1']).toBeGreaterThan(0)
    expect(seen['char-2']).toBeGreaterThan(0)
    expect(seen['char-1']).toBe(ctx.liveRegistry.get('char-1')?.character.experience)
    expect(seen['char-2']).toBe(ctx.liveRegistry.get('char-2')?.character.experience)
  })

  it('적립된 수령자가 없어도 사망 1건당 빈 목록으로 1회 호출한다', () => {
    const observer = vi.fn<(ids: readonly string[]) => void>()
    const ctx = setup({ onCreatureDeathAwards: observer })
    const dead = makeDead({ enemies: ['char-gone'] })
    const room = makeRoom({ roomId: 50, creatures: [dead] })
    accumulateDamage(ctx.ledgers.for(dead.instanceId), 'char-gone', 10)

    ctx.seams.fireCreatureDeath(dead, room, 500)

    expect(observer).toHaveBeenCalledTimes(1)
    expect(observer).toHaveBeenCalledWith([])
  })

  it('관찰자 미주입 시 적립·방 제거·원장 폐기가 그대로다', () => {
    const ctx = setup()
    const { dead, room } = seedGroupKill(ctx)

    expect(() => ctx.seams.fireCreatureDeath(dead, room, 500)).not.toThrow()

    expect(ctx.liveRegistry.get('char-1')?.character.experience).toBeGreaterThan(0)
    expect(ctx.liveRegistry.get('char-2')?.character.experience).toBeGreaterThan(0)
    expect(ctx.markCharacterDirty).toHaveBeenCalledTimes(2)
    expect(room.creatures).toEqual([])
    expect(ctx.discard).toHaveBeenCalledWith('50:c0')
  })
})

describe('assembleDeathSeams — fireCreatureDeath 드롭 방 투입(D8 해제, #196)', () => {
  /** 기여자 1명이 보상을 받을 만큼 피해를 준 몬스터와 바닥 아이템 1개가 있는 방을 만든다. */
  function seedDropKill(ctx: ReturnType<typeof setup>, overrides: Partial<CreatureInstance> = {}) {
    place(ctx.liveRegistry, makeCharacter({ _id: 'char-1', experience: 0 }))
    const dead = makeDead({ enemies: ['char-1'], ...overrides })
    const floor = makeItem('50:o1', '돌멩이')
    const room = makeRoom({ roomId: 50, creatures: [dead], items: [floor] })
    accumulateDamage(ctx.ledgers.for(dead.instanceId), 'char-1', 10)
    return { dead, floor, room }
  }

  it('인벤 → 금화 순서로 하나씩 이름 순서 자리에 넣는다(오라클 die 순서, D9)', () => {
    const ctx = setup()
    const loot = makeItem('50:o9', '녹슨 검')
    const { dead, floor, room } = seedDropKill(ctx, { gold: 500, inventory: [loot] })

    ctx.seams.fireCreatureDeath(dead, room, 500)

    // '500냥'(ASCII) < '녹슨 검' < '돌멩이'.
    expect(room.items).toHaveLength(3)
    expect(room.items[0]).toMatchObject({ instanceId: '50:c0:gold', name: '500냥', value: 500 })
    expect(room.items[1]).toBe(loot)
    expect(room.items[2]).toBe(floor)
    // 보상 경로가 투입과 함께 그대로 동작한다(양성 전제).
    expect(ctx.liveRegistry.get('char-1')?.character.experience).toBe(100)
    expect(ctx.logger.error).not.toHaveBeenCalled()
  })

  it('gold 0이고 인벤이 비면 room.items가 그대로다', () => {
    const ctx = setup()
    const { dead, floor, room } = seedDropKill(ctx, { gold: 0, inventory: [] })

    ctx.seams.fireCreatureDeath(dead, room, 500)

    expect(room.items).toEqual([floor])
  })

  it('MTRADE 몬스터는 인벤을 남기지 않고 금화만 넣는다', () => {
    const ctx = setup()
    const loot = makeItem('50:o9', '상품')
    const { dead, floor, room } = seedDropKill(ctx, {
      gold: 30,
      inventory: [loot],
      flags: F_SET('0'.repeat(16), MTRADE),
    })

    ctx.seams.fireCreatureDeath(dead, room, 500)

    expect(room.items.map((item) => item.instanceId)).toEqual(['50:c0:gold', floor.instanceId])
  })

  it('투입이 던져도 seam은 던지지 않고 몬스터 제거·원장 폐기를 끝내며 placeDrops 로그 1건을 남긴다', () => {
    const ctx = setup()
    const { dead, room } = seedDropKill(ctx, { gold: 500 })
    // 동결 배열의 push는 TypeError를 던진다 — 투입 단계만 실패시킨다.
    Object.freeze(room.items)

    expect(() => ctx.seams.fireCreatureDeath(dead, room, 500)).not.toThrow()

    expect(room.creatures.includes(dead)).toBe(false)
    expect(ctx.ledgers.has(dead.instanceId)).toBe(false)
    expect(ctx.logger.error).toHaveBeenCalledTimes(1)
    expect(ctx.logger.error).toHaveBeenCalledWith(
      expect.objectContaining({
        step: 'placeDrops',
        creatureInstanceId: '50:c0',
        roomId: 50,
      }),
      expect.any(String),
    )
    // 삼킨 예외가 동결 배열 push의 TypeError다 — 다른 단계의 실패가 섞이지 않았다.
    const logged: unknown = ctx.logger.error.mock.calls[0]?.[0]
    const err: unknown =
      typeof logged === 'object' && logged !== null && 'err' in logged ? logged.err : undefined
    expect(err).toBeInstanceOf(TypeError)
  })
})

/** 사망한 플레이어의 전투상태 — hp 0, 쿨다운 등 비활력 필드는 보존 단언용으로 0이 아닌 값을 싣는다. */
function makeDeadPlayer(overrides: Partial<PlayerCombatState> = {}): PlayerCombatState {
  return {
    characterId: 'char-1',
    hpCurrent: 0,
    mpCurrent: 3,
    level: 7,
    class: 4,
    effectiveStrength: 16,
    effectiveIntelligence: 10,
    piety: 0,
    armor: 5,
    thaco: 18,
    dexterity: 18,
    spells: new Array<number>(16).fill(0),
    realm: [0, 0, 0, 0],
    flags: '0'.repeat(16),
    alignment: 1,
    weapon: null,
    nextAttackAt: 777,
    nextCastAt: 0,
    charmList: [],
    charmedPlayers: [],
    charmedUntil: 0,
    ...overrides,
  }
}

describe('assembleDeathSeams — firePlayerDeath 상태 처리(§3.5)', () => {
  /** 출발 방(50)에 사망자를 점유시키고 라이브·전투 레지스트리에 등록한다. */
  function arrange(ctx: ReturnType<typeof setup>, roomId = 50) {
    const seed = makeCharacter({ _id: 'char-1', experience: 100_000, currentRoom: roomId })
    place(ctx.liveRegistry, seed)
    const dead = makeDeadPlayer()
    ctx.combatRegistry.register(dead)
    ctx.register.mockClear()
    ctx.combatRegister.mockClear()
    return { seed, dead }
  }

  it('죽인 몬스터 enemies에서만 사망자를 빼고(다른 적 순서 유지) 같은 방 다른 몬스터는 계속 기억한다 — 오라클 die(), 방 전체 제거에서 바뀜', () => {
    const ctx = setup()
    const { dead } = arrange(ctx)
    const a = makeCreature('50:c0', '몹A', { enemies: ['char-2', 'char-1', 'char-3'] })
    const b = makeCreature('50:c1', '몹B', { enemies: ['char-1'] })
    const c = makeCreature('50:c2', '몹C', { enemies: ['char-3', 'char-2'] })
    const room = makeRoom({ roomId: 50, creatures: [a, b, c], occupants: new Set(['char-1']) })

    ctx.seams.firePlayerDeath(dead, room, 500, a)

    expect(a.enemies).toEqual(['char-2', 'char-3'])
    expect(b.enemies).toEqual(['char-1'])
    expect(c.enemies).toEqual(['char-3', 'char-2'])
  })

  it('라이브 문서에 경험치 손실·부활 방 1008·hp/mp 풀회복을 적용한다', () => {
    const ctx = setup()
    const { seed, dead } = arrange(ctx)
    const room = makeRoom({ roomId: 50, occupants: new Set(['char-1']) })

    ctx.seams.firePlayerDeath(dead, room, 500)

    const revived = ctx.liveRegistry.get('char-1')?.character
    // level 7(<20) → 5% 손실: 100000 - 5000 = 95000(레벨 하한보다 크므로 클램프 없음).
    expect(revived?.experience).toBe(95_000)
    expect(revived?.currentRoom).toBe(1008)
    expect(revived?.hpCurrent).toBe(resolveHpMax(seed))
    expect(revived?.mpCurrent).toBe(resolveMpMax(seed))
  })

  it('출발 방 ≠ 부활 방이면 출발 방 점유 제거 → onRoomLeft → 부활 방 점유 추가 → onRoomEntered 순서다', () => {
    const ctx = setup()
    const { dead } = arrange(ctx)
    const room = makeRoom({ roomId: 50, occupants: new Set(['char-1', 'char-2']) })

    ctx.seams.firePlayerDeath(dead, room, 500)

    // 각 훅 시점에 이미 점유가 옮겨져 있어야 한다(left 시점 출발 방 false, entered 시점 부활 방 true).
    expect(ctx.calls).toEqual(['left:50:50:false', 'entered:1008:50:true'])
    expect(ctx.onRoomLeft).toHaveBeenCalledWith(room, { characterId: 'char-1', currentRoomId: 50 })
    // actor는 tryMove 관례대로 이동 전 위치(출발 방)를 싣는다.
    expect(ctx.onRoomEntered).toHaveBeenCalledWith(ctx.reviveRoom, {
      characterId: 'char-1',
      currentRoomId: 50,
    })
    expect([...room.occupants]).toEqual(['char-2'])
    expect(ctx.reviveRoom.occupants.has('char-1')).toBe(true)
  })

  it('부활 방에서 죽으면 점유·훅은 건드리지 않고 풀회복만 한다', () => {
    const ctx = setup()
    const { seed, dead } = arrange(ctx, 1008)
    ctx.reviveRoom.occupants.add('char-1')

    ctx.seams.firePlayerDeath(dead, ctx.reviveRoom, 500)

    expect(ctx.onRoomLeft).not.toHaveBeenCalled()
    expect(ctx.onRoomEntered).not.toHaveBeenCalled()
    expect([...ctx.reviveRoom.occupants]).toEqual(['char-1'])
    expect(ctx.liveRegistry.get('char-1')?.character.hpCurrent).toBe(resolveHpMax(seed))
  })

  it('새 전투상태를 등록한다 — 부활 문서로 재조립하고 hp/mp는 풀회복, 쿨다운은 dead에서 잇고 인자 dead는 불변이다', () => {
    const ctx = setup()
    const { seed, dead } = arrange(ctx)
    const room = makeRoom({ roomId: 50, occupants: new Set(['char-1']) })

    ctx.seams.firePlayerDeath(dead, room, 500)

    const next = ctx.combatRegistry.get('char-1')
    const revived = ctx.liveRegistry.get('char-1')!
    expect(next).not.toBe(dead)
    expect(ctx.combatRegister).toHaveBeenCalledTimes(1)
    // 장비 파생 값(armor·thaco 등)은 부활 라이브 엔트리로 다시 조립한 값이다(스펙 §3.2).
    expect(next).toEqual(
      assemblePlayerCombatState(revived, composeCharacterFlags(revived.character, 500), {
        hpCurrent: resolveHpMax(seed),
        mpCurrent: resolveMpMax(seed),
        nextAttackAt: dead.nextAttackAt,
        nextCastAt: dead.nextCastAt,
        charmList: dead.charmList,
        charmedPlayers: dead.charmedPlayers,
        charmedUntil: dead.charmedUntil,
      }),
    )
    expect(next?.hpCurrent).toBe(resolveHpMax(seed))
    expect(next?.mpCurrent).toBe(resolveMpMax(seed))
    expect(next?.nextAttackAt).toBe(dead.nextAttackAt)
    expect(next?.nextCastAt).toBe(dead.nextCastAt)
    // 옛 객체 보존(D5·반격 자격 판정 근거).
    expect(dead).toEqual(makeDeadPlayer())
    expect(dead.hpCurrent).toBe(0)
  })

  it('부활 전투상태 flags를 부활 문서로 다시 합성한다 — PPOISN·PDISEA는 내리고 PBLIND는 유지한다(D15)', () => {
    const ctx = setup()
    const seed = makeCharacter({
      _id: 'char-1',
      experience: 100_000,
      currentRoom: 50,
      statusEffects: {
        poison: { until: INDEFINITE_UNTIL, interval: 0 },
        disease: { until: INDEFINITE_UNTIL, interval: 0 },
        blind: { until: INDEFINITE_UNTIL },
      },
    })
    place(ctx.liveRegistry, seed)
    const staleFlags = F_SET(F_SET(F_SET('0'.repeat(16), PPOISN), PDISEA), PBLIND)
    const dead = makeDeadPlayer({ flags: staleFlags })
    ctx.combatRegistry.register(dead)
    const room = makeRoom({ roomId: 50, occupants: new Set(['char-1']) })

    ctx.seams.firePlayerDeath(dead, room, 500)

    const flags = ctx.combatRegistry.get('char-1')!.flags
    expect(F_ISSET(flags, PPOISN)).toBe(false)
    expect(F_ISSET(flags, PDISEA)).toBe(false)
    expect(F_ISSET(flags, PBLIND)).toBe(true)
    // 인자 dead는 바꾸지 않는다 — 옛 flags가 그대로 남는다.
    expect(dead).toEqual(makeDeadPlayer({ flags: staleFlags }))
  })

  it('liveRegistry에 재등록하고 markCharacterDirty를 부활 문서로 1회 부른다', () => {
    const ctx = setup()
    const inventory = [makeObjectInstance({ _id: 'inv-1' })]
    const seed = makeCharacter({ _id: 'char-1', experience: 1000, currentRoom: 50 })
    place(ctx.liveRegistry, seed, inventory)
    ctx.register.mockClear()
    const room = makeRoom({ roomId: 50, occupants: new Set(['char-1']) })

    ctx.seams.firePlayerDeath(makeDeadPlayer(), room, 500)

    const live = ctx.liveRegistry.get('char-1')
    expect(ctx.register).toHaveBeenCalledTimes(1)
    expect(live?.inventory).toBe(inventory)
    expect(ctx.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(ctx.markCharacterDirty).toHaveBeenCalledWith('char-1', live?.character)
    expect(seed.currentRoom).toBe(50) // 입력 문서는 바꾸지 않는다.
    expect(ctx.logger.error).not.toHaveBeenCalled()
  })

  it('부활 방 조회에 실패하면 logger.error 1회만 남기고 상태를 하나도 바꾸지 않는다', () => {
    const ctx = setup({ rooms: [] })
    const { seed, dead } = arrange(ctx)
    const crt = makeCreature('50:c0', '몹A', { enemies: ['char-1', 'char-2'] })
    const room = makeRoom({ roomId: 50, creatures: [crt], occupants: new Set(['char-1']) })

    ctx.seams.firePlayerDeath(dead, room, 500)

    expect(ctx.logger.error).toHaveBeenCalledTimes(1)
    expect(crt.enemies).toEqual(['char-1', 'char-2'])
    expect(ctx.liveRegistry.get('char-1')?.character).toBe(seed)
    expect(ctx.register).not.toHaveBeenCalled()
    expect(ctx.markCharacterDirty).not.toHaveBeenCalled()
    expect([...room.occupants]).toEqual(['char-1'])
    expect(ctx.onRoomLeft).not.toHaveBeenCalled()
    expect(ctx.onRoomEntered).not.toHaveBeenCalled()
    expect(ctx.combatRegister).not.toHaveBeenCalled()
    expect(ctx.combatRegistry.get('char-1')).toBe(dead)
  })

  it('라이브 엔트리가 없으면 logger.error를 남기고 상태를 바꾸지 않는다', () => {
    const ctx = setup()
    const dead = makeDeadPlayer()
    ctx.combatRegistry.register(dead)
    ctx.combatRegister.mockClear()
    const crt = makeCreature('50:c0', '몹A', { enemies: ['char-1'] })
    const room = makeRoom({ roomId: 50, creatures: [crt], occupants: new Set(['char-1']) })

    ctx.seams.firePlayerDeath(dead, room, 500)

    expect(ctx.logger.error).toHaveBeenCalledTimes(1)
    expect(crt.enemies).toEqual(['char-1'])
    expect(ctx.register).not.toHaveBeenCalled()
    expect(ctx.markCharacterDirty).not.toHaveBeenCalled()
    expect([...room.occupants]).toEqual(['char-1'])
    expect(ctx.reviveRoom.occupants.size).toBe(0)
    expect(ctx.onRoomLeft).not.toHaveBeenCalled()
    expect(ctx.onRoomEntered).not.toHaveBeenCalled()
    expect(ctx.combatRegister).not.toHaveBeenCalled()
  })

  it('playerDeathDeps에는 전송 seam이 없다(seam 헤더 D10 — 타입으로 고정)', () => {
    expectTypeOf<keyof DeathSeamDeps['playerDeathDeps']>().toEqualTypeOf<
      | 'resolveRoom'
      | 'combatRegistry'
      | 'onRoomEntered'
      | 'onRoomLeft'
      | 'reviveRoom'
      | 'markObjectDirty'
      | 'markObjectDeleted'
    >()
  })
})

describe('처치 성향 적립', () => {
  /** 기여자 한 명이 전체 피해를 준 몬스터를 처치시킨다. */
  function killSolo(ctx: ReturnType<typeof setup>, creatureAlignment: number) {
    const dead = makeDead({ enemies: ['char-1'], alignment: creatureAlignment })
    const room = makeRoom({ roomId: 50, creatures: [dead] })
    accumulateDamage(ctx.ledgers.for(dead.instanceId), 'char-1', 10)
    ctx.seams.fireCreatureDeath(dead, room, 500)
  }

  it.each([
    [-500, 100],
    [1000, -200],
    [0, 0],
  ])('몬스터 성향 %i 처치 → 기여자 라이브 성향 %i', (creatureAlignment, expected) => {
    const ctx = setup()
    place(ctx.liveRegistry, makeCharacter({ _id: 'char-1', alignment: 0 }))

    killSolo(ctx, creatureAlignment)

    expect(ctx.liveRegistry.get('char-1')?.character.alignment).toBe(expected)
  })

  it('적립은 ±1000으로 클램프한다 — 시작 950 + 델타 +200 → 1000', () => {
    const ctx = setup()
    place(ctx.liveRegistry, makeCharacter({ _id: 'char-1', alignment: 950 }))

    killSolo(ctx, -1000)

    expect(ctx.liveRegistry.get('char-1')?.character.alignment).toBe(1000)
  })

  it('기여자 2명 모두 같은 델타를 받는다(원본 루프 내부)', () => {
    const ctx = setup()
    place(ctx.liveRegistry, makeCharacter({ _id: 'char-1', alignment: 0 }))
    place(ctx.liveRegistry, makeCharacter({ _id: 'char-2', name: '타이', alignment: 50 }))
    const dead = makeDead({ enemies: ['char-1', 'char-2'], alignment: -500 })
    const room = makeRoom({ roomId: 50, creatures: [dead] })
    const ledger = ctx.ledgers.for(dead.instanceId)
    accumulateDamage(ledger, 'char-1', 5)
    accumulateDamage(ledger, 'char-2', 5)

    ctx.seams.fireCreatureDeath(dead, room, 500)

    expect(ctx.liveRegistry.get('char-1')?.character.alignment).toBe(100)
    expect(ctx.liveRegistry.get('char-2')?.character.alignment).toBe(150)
  })

  it('markCharacterDirty에 넘긴 문서의 alignment가 적립 값이다', () => {
    const ctx = setup()
    place(ctx.liveRegistry, makeCharacter({ _id: 'char-1', alignment: 0 }))

    killSolo(ctx, -500)

    expect(ctx.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(ctx.markCharacterDirty).toHaveBeenCalledWith(
      'char-1',
      expect.objectContaining({ alignment: 100 }),
    )
  })

  it('등록 전투상태는 같은 객체를 유지한 채 alignment만 적립 값으로 바뀐다(D6)', () => {
    const ctx = setup()
    place(ctx.liveRegistry, makeCharacter({ _id: 'char-1', alignment: 0 }))
    const combat = makeDeadPlayer({ characterId: 'char-1', hpCurrent: 20, alignment: 0 })
    ctx.combatRegistry.register(combat)
    ctx.combatRegister.mockClear()

    killSolo(ctx, -500)

    expect(ctx.combatRegistry.get('char-1')).toBe(combat)
    expect(combat.alignment).toBe(100)
    // 새 객체로 교체하지 않는다 — register를 다시 부르지 않는다.
    expect(ctx.combatRegister).not.toHaveBeenCalled()
  })

  it('등록 전투상태가 없는 기여자는 처치 뒤에도 전투상태가 생기지 않는다', () => {
    const ctx = setup()
    place(ctx.liveRegistry, makeCharacter({ _id: 'char-1', alignment: 0 }))

    killSolo(ctx, -500)

    expect(ctx.liveRegistry.get('char-1')?.character.alignment).toBe(100)
    expect(ctx.combatRegistry.get('char-1')).toBeUndefined()
  })
})

describe('assembleDeathSeams — fireCreatureDeath 드롭 이름 순서 삽입(D9)', () => {
  it('인벤 → 금화를 원래 순서대로 하나씩 (이름, adjustment) 순서 자리에 넣는다', () => {
    const ctx = setup()
    place(ctx.liveRegistry, makeCharacter({ _id: 'char-1', experience: 0 }))
    const loot = makeItem('50:o9', '장검')
    const dead = makeDead({ enemies: ['char-1'], gold: 500, inventory: [loot] })
    const helm = makeItem('50:o1', '투구')
    const mask = makeItem('50:o2', '가면')
    const room = makeRoom({ roomId: 50, creatures: [dead], items: [helm, mask] })
    accumulateDamage(ctx.ledgers.for(dead.instanceId), 'char-1', 10)

    ctx.seams.fireCreatureDeath(dead, room, 500)

    // 장검 → 투구 앞, 500냥(ASCII) → 맨 앞. 가면은 정렬되지 않은 채 끝에 남는다.
    expect(room.items.map((item) => item.instanceId)).toEqual([
      '50:c0:gold',
      '50:o9',
      '50:o1',
      '50:o2',
    ])
    expect(ctx.logger.error).not.toHaveBeenCalled()
  })
})
