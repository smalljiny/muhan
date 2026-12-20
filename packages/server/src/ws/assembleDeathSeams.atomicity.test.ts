import { describe, it, expect, vi } from 'vitest'
import type { CreatureInstance, ItemInstance, RoomNode } from 'shared'
import { assembleDeathSeams } from './assembleDeathSeams.js'
import { makeCreature, makeItem, makeRoom } from '../world/roomFixtures.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import type { LiveCharacter } from '../world/liveCharacterRegistry.js'
import {
  buildSpawnTemplateIndex,
  createInstanceIdAllocator,
  type InstanceIdAllocator,
} from '../world/spawn.js'
import { createCreatureLedgers } from '../combat/creatureLedgers.js'
import { accumulateDamage } from '../combat/enmity.js'
import { F_SET, MSUMMO } from '../world/hexFlags.js'
import { createCombatRegistry, type CombatRegistry } from '../combat/combatRegistry.js'
import type { PlayerCombatState } from '../combat/playerState.js'
import { makePlayer } from '../combat/combatTick.testutil.js'

/**
 * fireCreatureDeath 원자성 — 단계별 실패 주입 테스트(스펙 §3.1 I1·I2·I3·I5, §3.7).
 *
 * 각 케이스는 기여자 두 명(p1·p2)이 같은 몬스터에 피해를 5씩 준 상태에서 한 단계에 예외를 주입하고,
 * seam이 끝난 뒤 다음을 단정한다:
 *   - I1: 기여자 경험치는 1회분(60)만 오른다.
 *   - I2: 죽은 몬스터가 `room.creatures`에 없고 `ledgers.has(id) === false`다.
 *   - I3: 한 기여자의 실패가 다른 기여자의 적립을 막지 않는다.
 *   - I5: 삼킨 예외는 `{ err, step, 식별자, roomId }` 로그 정확히 1건이다.
 *
 * 원장·라이브 레지스트리·몬스터 사망 deps는 실제 구현을 쓰고 실패만 spy로 얹는다. 실패 지점을 mock으로
 * 통째로 갈아끼우면 "실패한 단계 뒤가 실제로 실행됐는가"를 관측할 수 없다.
 */

/** 기여자 한 명이 받는 경험치 — expdiv 100*5/10 = 50, 그룹킬 보너스 exp/10 = 10. */
const SHARE = 60
const CREATURE_ID = '50:c0'
const ROOM_ID = 50

interface HarnessOptions {
  readonly onCreatureDeathAwards?: (ids: readonly string[]) => void
  readonly alloc?: InstanceIdAllocator
  /** 전투 레지스트리 주입 — 기본은 아무도 등록되지 않은 스텁이다(처치 성향 동기화 케이스가 바꾼다). */
  readonly combatRegistry?: Pick<CombatRegistry, 'get' | 'register'>
}

function setup(options: HarnessOptions = {}) {
  const liveRegistry = createLiveCharacterRegistry()
  const ledgers = createCreatureLedgers()
  const markCharacterDirty = vi.fn()
  const logger = { error: vi.fn() }
  const realRegister = liveRegistry.register.bind(liveRegistry)

  liveRegistry.register({ character: makeCharacter({ _id: 'p1', experience: 0 }), inventory: [] })
  liveRegistry.register({
    character: makeCharacter({ _id: 'p2', name: '타이', experience: 0 }),
    inventory: [],
  })

  const seams = assembleDeathSeams({
    liveRegistry,
    ledgers,
    markCharacterDirty,
    creatureDeathDeps: {
      templates: buildSpawnTemplateIndex([]),
      alloc: options.alloc ?? createInstanceIdAllocator(),
    },
    logger,
    onCreatureDeathAwards: options.onCreatureDeathAwards,
    playerDeathDeps: {
      resolveRoom: () => undefined,
      combatRegistry: options.combatRegistry ?? { get: vi.fn(() => undefined), register: vi.fn() },
      onRoomEntered: vi.fn(),
      onRoomLeft: vi.fn(),
      markObjectDirty: vi.fn(),
      markObjectDeleted: vi.fn(),
    },
  })

  return { liveRegistry, ledgers, markCharacterDirty, logger, realRegister, seams }
}

/** p1·p2가 5씩 피해를 준 죽은 몬스터(exp 100, hpmax 10)와 그 방을 만든다. */
function seedKill(
  ctx: ReturnType<typeof setup>,
  overrides: Partial<CreatureInstance> = {},
  floorItems: ItemInstance[] = [],
): { dead: CreatureInstance; room: RoomNode } {
  const dead = makeCreature(CREATURE_ID, '고정몹', {
    hpmax: 10,
    hpcur: 0,
    experience: 100,
    alignment: 0,
    enemies: ['p1', 'p2'],
    ...overrides,
  })
  const room = makeRoom({ roomId: ROOM_ID, creatures: [dead], items: floorItems })
  const ledger = ctx.ledgers.for(dead.instanceId)
  accumulateDamage(ledger, 'p1', 5)
  accumulateDamage(ledger, 'p2', 5)
  return { dead, room }
}

/** 방 바닥의 금화 드롭(`:gold` id) 목록 — 재진입 규칙 단언용. */
function goldDropsIn(room: RoomNode): ItemInstance[] {
  return room.items.filter((item) => item.instanceId.endsWith(':gold'))
}

function experienceOf(ctx: ReturnType<typeof setup>, id: string): number | undefined {
  return ctx.liveRegistry.get(id)?.character.experience
}

/** I2 — 죽은 몬스터가 방에서 빠졌고 그 원장이 라우터에 남지 않았다. */
function expectRemovedAndDiscarded(
  ctx: ReturnType<typeof setup>,
  dead: CreatureInstance,
  room: RoomNode,
): void {
  expect(room.creatures.includes(dead)).toBe(false)
  expect(ctx.ledgers.has(dead.instanceId)).toBe(false)
}

/** I5 — 로그 정확히 1건, 단계·식별자·방 번호와 원래 예외를 싣는다. */
function expectSingleLog(
  ctx: ReturnType<typeof setup>,
  context: Record<string, unknown>,
  err: Error,
): void {
  expect(ctx.logger.error).toHaveBeenCalledTimes(1)
  expect(ctx.logger.error).toHaveBeenCalledWith(
    expect.objectContaining({
      err,
      creatureInstanceId: CREATURE_ID,
      roomId: ROOM_ID,
      ...context,
    }),
    expect.any(String),
  )
}

describe('assembleDeathSeams — fireCreatureDeath 확정 단계 격리(I1·I2·I3·I5)', () => {
  it('markCharacterDirty가 p1에서만 던져도 두 기여자 모두 적립되고 p1도 수령자에 포함된다(D3)', () => {
    const observer = vi.fn<(ids: readonly string[]) => void>()
    const ctx = setup({ onCreatureDeathAwards: observer })
    const boom = new Error('mark 실패')
    ctx.markCharacterDirty.mockImplementation((id: string) => {
      if (id === 'p1') throw boom
    })
    const { dead, room } = seedKill(ctx)

    expect(() => ctx.seams.fireCreatureDeath(dead, room, 500)).not.toThrow()

    expect(experienceOf(ctx, 'p1')).toBe(SHARE)
    expect(experienceOf(ctx, 'p2')).toBe(SHARE)
    expect(ctx.markCharacterDirty).toHaveBeenCalledTimes(2)
    // register가 성공했으므로 라이브 경험치가 실제로 올랐다 — character:stats 통지 대상이다.
    expect(observer).toHaveBeenCalledTimes(1)
    expect(observer).toHaveBeenCalledWith(['p1', 'p2'])
    expectRemovedAndDiscarded(ctx, dead, room)
    expectSingleLog(ctx, { step: 'markCharacterDirty', characterId: 'p1' }, boom)
  })

  it('liveRegistry.register가 p1에서만 던지면 p1은 불변·수령자 제외, p2는 적립된다', () => {
    const observer = vi.fn<(ids: readonly string[]) => void>()
    const ctx = setup({ onCreatureDeathAwards: observer })
    const boom = new Error('register 실패')
    vi.spyOn(ctx.liveRegistry, 'register').mockImplementation((live: LiveCharacter) => {
      if (live.character._id === 'p1') throw boom
      ctx.realRegister(live)
    })
    const { dead, room } = seedKill(ctx)

    expect(() => ctx.seams.fireCreatureDeath(dead, room, 500)).not.toThrow()

    expect(experienceOf(ctx, 'p1')).toBe(0)
    expect(experienceOf(ctx, 'p2')).toBe(SHARE)
    // 등록되지 않은 적립 문서를 영속 마킹하면 라이브와 저장본이 갈린다 — p1은 마킹하지 않는다.
    expect(ctx.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(ctx.markCharacterDirty).toHaveBeenCalledWith(
      'p2',
      expect.objectContaining({ experience: SHARE }),
    )
    expect(observer).toHaveBeenCalledTimes(1)
    expect(observer).toHaveBeenCalledWith(['p2'])
    expectRemovedAndDiscarded(ctx, dead, room)
    expectSingleLog(ctx, { step: 'register', characterId: 'p1' }, boom)
  })

  it('onCreatureDeathAwards가 던져도 적립은 유지되고 방 제거·원장 폐기가 끝난다', () => {
    const boom = new Error('observer 실패')
    const ctx = setup({
      onCreatureDeathAwards: () => {
        throw boom
      },
    })
    const { dead, room } = seedKill(ctx)

    expect(() => ctx.seams.fireCreatureDeath(dead, room, 500)).not.toThrow()

    expect(experienceOf(ctx, 'p1')).toBe(SHARE)
    expect(experienceOf(ctx, 'p2')).toBe(SHARE)
    expectRemovedAndDiscarded(ctx, dead, room)
    expectSingleLog(ctx, { step: 'onCreatureDeathAwards' }, boom)
    // 몬스터 단위 단계의 로그에는 characterId를 싣지 않는다(헤더 계약).
    expect(ctx.logger.error.mock.calls[0]?.[0]).not.toHaveProperty('characterId')
  })

  it('onCreatureDeath 내부 의존(id 발급기)이 던져도 적립은 끝나 있고 몬스터 제거·원장 폐기가 끝난다', () => {
    const boom = new Error('alloc 실패')
    const ctx = setup({
      alloc: {
        next: (): number => {
          throw boom
        },
      },
    })
    // MSUMMO + special ≠ 0이어야 소환 단계가 발급기를 부른다.
    const { dead, room } = seedKill(ctx, { flags: F_SET('0'.repeat(16), MSUMMO), special: 123 })

    expect(() => ctx.seams.fireCreatureDeath(dead, room, 500)).not.toThrow()

    expect(experienceOf(ctx, 'p1')).toBe(SHARE)
    expect(experienceOf(ctx, 'p2')).toBe(SHARE)
    expectRemovedAndDiscarded(ctx, dead, room)
    expectSingleLog(ctx, { step: 'onCreatureDeath' }, boom)
  })

  it('로거 자체가 던져도 seam은 던지지 않고 방 제거·원장 폐기를 끝낸다', () => {
    const ctx = setup()
    ctx.logger.error.mockImplementation(() => {
      throw new Error('logger 실패')
    })
    ctx.markCharacterDirty.mockImplementation(() => {
      throw new Error('mark 실패')
    })
    const { dead, room } = seedKill(ctx)

    expect(() => ctx.seams.fireCreatureDeath(dead, room, 500)).not.toThrow()

    expect(experienceOf(ctx, 'p1')).toBe(SHARE)
    expect(experienceOf(ctx, 'p2')).toBe(SHARE)
    expectRemovedAndDiscarded(ctx, dead, room)
    // 격리가 로그를 시도했음을 고정한다 — p1·p2의 markCharacterDirty 실패 각 1건.
    expect(ctx.logger.error).toHaveBeenCalledTimes(2)
  })
})

describe('assembleDeathSeams — fireCreatureDeath 재진입·준비 단계 예외', () => {
  it('같은 몬스터에 seam을 두 번 불러도 경험치는 1회분이고 원장이 라우터에 남지 않는다', () => {
    const ctx = setup()
    const { dead, room } = seedKill(ctx)

    ctx.seams.fireCreatureDeath(dead, room, 500)
    ctx.seams.fireCreatureDeath(dead, room, 501)

    expect(experienceOf(ctx, 'p1')).toBe(SHARE)
    expect(experienceOf(ctx, 'p2')).toBe(SHARE)
    // 2회차의 for()가 빈 원장을 새로 만들어도 finally의 discard가 다시 지운다.
    expectRemovedAndDiscarded(ctx, dead, room)
    expect(ctx.logger.error).not.toHaveBeenCalled()
  })

  it('MSUMMO 몬스터에 seam을 두 번 불러도 소환 단계는 1회만 실행된다', () => {
    // 템플릿 인덱스가 비어 실제 소환은 일어나지 않지만, 소환 단계는 템플릿 조회 전에 발급기를 부른다 —
    // 발급기 호출 횟수가 곧 소환 시도 횟수다.
    const next = vi.fn(() => 0)
    const ctx = setup({ alloc: { next } })
    const { dead, room } = seedKill(ctx, { flags: F_SET('0'.repeat(16), MSUMMO), special: 123 })

    ctx.seams.fireCreatureDeath(dead, room, 500)
    ctx.seams.fireCreatureDeath(dead, room, 501)

    expect(next).toHaveBeenCalledTimes(1)
    expectRemovedAndDiscarded(ctx, dead, room)
    expect(ctx.logger.error).not.toHaveBeenCalled()
  })

  it('금화 가진 몬스터에 seam을 두 번 불러도 방 바닥 금화는 1개다(재진입 규칙)', () => {
    const ctx = setup()
    const { dead, room } = seedKill(ctx, { gold: 500 })

    ctx.seams.fireCreatureDeath(dead, room, 500)
    ctx.seams.fireCreatureDeath(dead, room, 501)

    expect(goldDropsIn(room)).toHaveLength(1)
    expectRemovedAndDiscarded(ctx, dead, room)
    expect(ctx.logger.error).not.toHaveBeenCalled()
  })

  it('첫 호출 뒤 금화를 방에서 빼고 seam을 다시 불러도 금화가 다시 생기지 않는다', () => {
    const ctx = setup()
    const { dead, room } = seedKill(ctx, { gold: 500 })

    ctx.seams.fireCreatureDeath(dead, room, 500)
    const goldIndex = room.items.findIndex((item) => item.instanceId.endsWith(':gold'))
    expect(goldIndex).toBeGreaterThanOrEqual(0) // 양성 전제 — 1회차에 금화가 실제로 들어갔다.
    room.items.splice(goldIndex, 1) // 줍기를 흉내 낸다(방 아이템 가변 carve-out).
    ctx.seams.fireCreatureDeath(dead, room, 501)

    expect(goldDropsIn(room)).toHaveLength(0)
  })

  it('준비 단계(분배 계산)가 던지면 예외를 다시 던지되 방 제거·원장 폐기를 끝내고 아무도 적립하지 않으며 드롭도 넣지 않는다', () => {
    const ctx = setup()
    const loot = makeItem('50:o9', '녹슨 검')
    const floor = makeItem('50:o1', '돌멩이')
    const { dead, room } = seedKill(ctx, { gold: 500, inventory: [loot] }, [floor])
    const boom = new Error('원장 손상')
    vi.spyOn(ctx.ledgers.for(dead.instanceId), 'get').mockImplementation(() => {
      throw boom
    })

    expect(() => ctx.seams.fireCreatureDeath(dead, room, 500)).toThrow(boom)

    expect(experienceOf(ctx, 'p1')).toBe(0)
    expect(experienceOf(ctx, 'p2')).toBe(0)
    expect(ctx.markCharacterDirty).not.toHaveBeenCalled()
    // 보상과 드롭은 같은 분배 결과에서 나온다 — 분배 결과가 없으면 투입하지 않는다(spec §3.1 재진입 규칙).
    expect(room.items).toEqual([floor])
    expectRemovedAndDiscarded(ctx, dead, room)
    // 삼키지 않은 예외는 상위(tick 래퍼)가 몬스터 단위로 기록한다 — 여기서 중복 로그를 남기지 않는다.
    expect(ctx.logger.error).not.toHaveBeenCalled()
  })

  it('적립 준비(prepareCredits)가 던져도 분배 결과가 있으므로 드롭은 투입된다 — 오라클 die의 드롭은 경험치 루프와 독립(D4)', () => {
    const ctx = setup()
    const loot = makeItem('50:o9', '녹슨 검')
    const floor = makeItem('50:o1', '돌멩이')
    const { dead, room } = seedKill(ctx, { gold: 500, inventory: [loot] }, [floor])
    const boom = new Error('레지스트리 조회 실패')
    // 분배 계산은 원장만 읽는다 — 라이브 레지스트리 조회는 적립 준비 단계에서 처음 일어난다.
    vi.spyOn(ctx.liveRegistry, 'get').mockImplementation(() => {
      throw boom
    })

    expect(() => ctx.seams.fireCreatureDeath(dead, room, 500)).toThrow(boom)

    // 이름 순서 삽입(D9) — '500냥'(ASCII) < '녹슨 검' < '돌멩이'.
    expect(room.items).toHaveLength(3)
    expect(room.items[0]).toMatchObject({ instanceId: `${CREATURE_ID}:gold`, name: '500냥' })
    expect(room.items[1]).toBe(loot)
    expect(room.items[2]).toBe(floor)
    expect(ctx.markCharacterDirty).not.toHaveBeenCalled()
    expectRemovedAndDiscarded(ctx, dead, room)
    expect(ctx.logger.error).not.toHaveBeenCalled()
  })
})

describe('assembleDeathSeams — 처치 성향 적립의 원자성(#197 규칙, D6·D7)', () => {
  /** 등록 전투상태 픽스처 — 성향 0에서 시작한다. alignment 외 필드는 이 테스트가 보지 않는다. */
  const makeCombat = (characterId: string): PlayerCombatState => makePlayer({ characterId, alignment: 0 })

  /** p1·p2 모두 성향 0, 전투상태가 등록된 실제 레지스트리. */
  function setupWithCombat() {
    const combatRegistry = createCombatRegistry()
    const p1Combat = makeCombat('p1')
    const p2Combat = makeCombat('p2')
    combatRegistry.register(p1Combat)
    combatRegistry.register(p2Combat)
    const ctx = setup({ combatRegistry })
    for (const id of ['p1', 'p2']) {
      const live = ctx.liveRegistry.get(id)
      if (live === undefined) throw new Error('픽스처 누락')
      ctx.realRegister({ ...live, character: { ...live.character, alignment: 0 } })
    }
    return { ctx, combatRegistry, p1Combat, p2Combat }
  }

  function alignmentOf(ctx: ReturnType<typeof setup>, id: string): number | undefined {
    return ctx.liveRegistry.get(id)?.character.alignment
  }

  it('liveRegistry.register가 p1에서 던지면 p1은 경험치·성향·전투상태 성향 모두 미적용이다', () => {
    const { ctx, p1Combat, p2Combat } = setupWithCombat()
    const boom = new Error('register 실패')
    vi.spyOn(ctx.liveRegistry, 'register').mockImplementation((live: LiveCharacter) => {
      if (live.character._id === 'p1') throw boom
      ctx.realRegister(live)
    })
    // 몬스터 성향 -500 → 델타 +100.
    const { dead, room } = seedKill(ctx, { alignment: -500 })

    expect(() => ctx.seams.fireCreatureDeath(dead, room, 500)).not.toThrow()

    expect(experienceOf(ctx, 'p1')).toBe(0)
    expect(alignmentOf(ctx, 'p1')).toBe(0)
    expect(p1Combat.alignment).toBe(0)
    expect(experienceOf(ctx, 'p2')).toBe(SHARE)
    expect(alignmentOf(ctx, 'p2')).toBe(100)
    expect(p2Combat.alignment).toBe(100)
    expectRemovedAndDiscarded(ctx, dead, room)
    expectSingleLog(ctx, { step: 'register', characterId: 'p1' }, boom)
  })

  it('markCharacterDirty만 p1에서 던지면 p1의 라이브 성향과 전투상태 성향은 올라 있다', () => {
    const { ctx, p1Combat } = setupWithCombat()
    const boom = new Error('mark 실패')
    ctx.markCharacterDirty.mockImplementation((id: string) => {
      if (id === 'p1') throw boom
    })
    const { dead, room } = seedKill(ctx, { alignment: -500 })

    expect(() => ctx.seams.fireCreatureDeath(dead, room, 500)).not.toThrow()

    expect(alignmentOf(ctx, 'p1')).toBe(100)
    expect(p1Combat.alignment).toBe(100)
    expectSingleLog(ctx, { step: 'markCharacterDirty', characterId: 'p1' }, boom)
  })

  it('syncCombatAlignment가 p1에서 던지면 로그 1건을 남기고 p2 적립·드롭 투입·몬스터 제거·원장 폐기가 계속된다', () => {
    const boom = new Error('get 실패')
    const p2Combat = makeCombat('p2')
    const combatRegistry: Pick<CombatRegistry, 'get' | 'register'> = {
      get: vi.fn((id: string) => {
        if (id === 'p1') throw boom
        return id === 'p2' ? p2Combat : undefined
      }),
      register: vi.fn(),
    }
    const ctx = setup({ combatRegistry })
    const { dead, room } = seedKill(ctx, { alignment: -500, gold: 500 })
    const before = alignmentOf(ctx, 'p2') ?? 0

    expect(() => ctx.seams.fireCreatureDeath(dead, room, 500)).not.toThrow()

    expectSingleLog(ctx, { step: 'syncCombatAlignment', characterId: 'p1' }, boom)
    // 라이브 적립은 register에서 이미 확정됐고, 마킹도 계속된다.
    expect(experienceOf(ctx, 'p1')).toBe(SHARE)
    expect(ctx.markCharacterDirty).toHaveBeenCalledTimes(2)
    expect(experienceOf(ctx, 'p2')).toBe(SHARE)
    expect(p2Combat.alignment).toBe(alignmentOf(ctx, 'p2'))
    expect(alignmentOf(ctx, 'p2')).toBe(before + 100)
    expect(combatRegistry.register).not.toHaveBeenCalled()
    expect(goldDropsIn(room)).toHaveLength(1)
    expectRemovedAndDiscarded(ctx, dead, room)
  })
})
