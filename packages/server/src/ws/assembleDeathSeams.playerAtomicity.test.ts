import { describe, it, expect, vi } from 'vitest'
import { resolveHpMax, resolveMpMax, type Character, type RoomNode } from 'shared'
import { assembleDeathSeams } from './assembleDeathSeams.js'
import { makeRoom } from '../world/roomFixtures.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { buildSpawnTemplateIndex, createInstanceIdAllocator } from '../world/spawn.js'
import { createCreatureLedgers } from '../combat/creatureLedgers.js'
import { createCombatRegistry } from '../combat/combatRegistry.js'
import type { PlayerCombatState } from '../combat/playerState.js'
import type { MoveActor } from '../world/moveTypes.js'
import { F_ISSET, F_SET, PPOISN } from '../world/hexFlags.js'
import { NO_FLAGS } from '../world/roomFixtures.testutil.js'

/**
 * firePlayerDeath 원자성 — 단계별 실패 주입 테스트(스펙 §3.1 I4·I5, §3.2, §3.7).
 *
 * 출발 방(50)에서 죽은 사망자가 부활 방(1008)으로 옮겨지는 시나리오에서 훅·영속 마킹 중 하나에 예외를
 * 주입하고, seam이 던지지 않은 채 끝난 뒤 다음을 단정한다:
 *   - I4: 출발 방 점유에 없고 부활 방 점유에 있으며, 라이브 문서 `currentRoom`이 부활 방이고, 전투
 *     레지스트리의 hp·mp가 최대치다.
 *   - I5: 삼킨 예외는 `{ err, step, characterId, roomId }` 로그 정확히 1건이다(몬스터 id는 싣지 않는다).
 *
 * 라이브·전투 레지스트리는 실제 구현을 쓰고 실패만 spy로 얹는다 — 실패 지점 뒤가 실제로 실행됐는지를
 * 관측하려면 상태를 실제로 들고 있어야 한다.
 */

const CHARACTER_ID = 'char-1'
const FROM_ROOM_ID = 50
const REVIVE_ROOM_ID = 1008

interface HookSnapshot {
  readonly currentRoom: number | undefined
  readonly experience: number | undefined
  readonly hpCurrent: number | undefined
}

function setup() {
  const liveRegistry = createLiveCharacterRegistry()
  const combatRegistry = createCombatRegistry()
  const markCharacterDirty = vi.fn()
  const logger = { error: vi.fn() }
  const reviveRoom = makeRoom({ roomId: REVIVE_ROOM_ID, name: '부활의 방' })
  const from = makeRoom({ roomId: FROM_ROOM_ID, occupants: new Set([CHARACTER_ID]) })

  // 훅이 호출 시점에 본 라이브 문서·전투 레지스트리 값을 기록한다(T2.1 (d)).
  const seen: { left?: HookSnapshot; entered?: HookSnapshot } = {}
  const snapshot = (): HookSnapshot => ({
    currentRoom: liveRegistry.get(CHARACTER_ID)?.character.currentRoom,
    experience: liveRegistry.get(CHARACTER_ID)?.character.experience,
    hpCurrent: combatRegistry.get(CHARACTER_ID)?.hpCurrent,
  })
  const onRoomLeft = vi.fn((_room: RoomNode, _actor: MoveActor) => {
    seen.left = snapshot()
  })
  const onRoomEntered = vi.fn((_room: RoomNode, _actor: MoveActor) => {
    seen.entered = snapshot()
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
      onRoomEntered,
      onRoomLeft,
      markObjectDirty: vi.fn(),
      markObjectDeleted: vi.fn(),
    },
  })

  const seed: Character = makeCharacter({
    _id: CHARACTER_ID,
    experience: 100_000,
    currentRoom: FROM_ROOM_ID,
  })
  liveRegistry.register({ character: seed, inventory: [] })
  const dead: PlayerCombatState = {
    characterId: CHARACTER_ID,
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
    // 낡은 중독 비트 — 부활 문서에는 독이 없으므로 재합성된 flags에서는 내려가야 한다(I4의 flags).
    flags: F_SET(NO_FLAGS, PPOISN),
    alignment: 1,
    weapon: null,
    nextAttackAt: 777,
    nextCastAt: 0,
    charmList: [],
    charmedPlayers: [],
    charmedUntil: 0,
  }
  combatRegistry.register(dead)

  return {
    liveRegistry,
    combatRegistry,
    markCharacterDirty,
    logger,
    reviveRoom,
    from,
    onRoomLeft,
    onRoomEntered,
    seen,
    seed,
    dead,
    seams,
  }
}

type Ctx = ReturnType<typeof setup>

/** I4 — 점유·라이브 문서·전투 레지스트리가 모두 "부활 방, 풀회복"을 가리킨다. */
function expectRevived(ctx: Ctx): void {
  expect(ctx.from.occupants.has(CHARACTER_ID)).toBe(false)
  expect(ctx.reviveRoom.occupants.has(CHARACTER_ID)).toBe(true)
  expect(ctx.liveRegistry.get(CHARACTER_ID)?.character.currentRoom).toBe(REVIVE_ROOM_ID)
  const combat = ctx.combatRegistry.get(CHARACTER_ID)
  expect(combat?.hpCurrent).toBe(resolveHpMax(ctx.seed))
  expect(combat?.mpCurrent).toBe(resolveMpMax(ctx.seed))
  expect(F_ISSET(combat?.flags ?? ctx.dead.flags, PPOISN)).toBe(false)
}

/** I5 — 로그 정확히 1건, 단계·사망자·사망한 방 번호와 원래 예외를 싣고 몬스터 id는 싣지 않는다. */
function expectSingleLog(ctx: Ctx, step: string, err: Error): void {
  expect(ctx.logger.error).toHaveBeenCalledTimes(1)
  expect(ctx.logger.error).toHaveBeenCalledWith(
    expect.objectContaining({ err, step, characterId: CHARACTER_ID, roomId: FROM_ROOM_ID }),
    expect.stringContaining('firePlayerDeath:'),
  )
  expect(ctx.logger.error.mock.calls[0]?.[0]).not.toHaveProperty('creatureInstanceId')
}

describe('assembleDeathSeams — firePlayerDeath 확정 단계 격리(I4·I5)', () => {
  it('onRoomLeft가 던져도 점유 이동·onRoomEntered·레지스트리 등록·영속 마킹을 끝낸다', () => {
    const ctx = setup()
    const boom = new Error('onRoomLeft 실패')
    ctx.onRoomLeft.mockImplementation(() => {
      throw boom
    })

    expect(() => ctx.seams.firePlayerDeath(ctx.dead, ctx.from, 500)).not.toThrow()

    expectRevived(ctx)
    expect(ctx.onRoomEntered).toHaveBeenCalledTimes(1)
    expect(ctx.markCharacterDirty).toHaveBeenCalledTimes(1)
    expectSingleLog(ctx, 'onRoomLeft', boom)
  })

  it('onRoomEntered가 던져도 레지스트리 등록·영속 마킹을 끝낸다', () => {
    const ctx = setup()
    const boom = new Error('onRoomEntered 실패')
    ctx.onRoomEntered.mockImplementation(() => {
      throw boom
    })

    expect(() => ctx.seams.firePlayerDeath(ctx.dead, ctx.from, 500)).not.toThrow()

    expectRevived(ctx)
    expect(ctx.onRoomLeft).toHaveBeenCalledTimes(1)
    expect(ctx.markCharacterDirty).toHaveBeenCalledTimes(1)
    expectSingleLog(ctx, 'onRoomEntered', boom)
  })

  it('markCharacterDirty가 던져도 라이브 상태는 확정된 부활 상태로 남는다(D3)', () => {
    const ctx = setup()
    const boom = new Error('mark 실패')
    ctx.markCharacterDirty.mockImplementation(() => {
      throw boom
    })

    expect(() => ctx.seams.firePlayerDeath(ctx.dead, ctx.from, 500)).not.toThrow()

    expectRevived(ctx)
    expectSingleLog(ctx, 'markCharacterDirty', boom)
  })

  it('로거 자체가 던져도 seam은 던지지 않고 부활 상태를 맞춘다', () => {
    const ctx = setup()
    ctx.logger.error.mockImplementation(() => {
      throw new Error('logger 실패')
    })
    ctx.onRoomLeft.mockImplementation(() => {
      throw new Error('onRoomLeft 실패')
    })

    expect(() => ctx.seams.firePlayerDeath(ctx.dead, ctx.from, 500)).not.toThrow()

    expectRevived(ctx)
    expect(ctx.logger.error).toHaveBeenCalledTimes(1)
  })

  it('선행 조건 실패 로그에서 로거가 던져도 seam은 던지지 않고 상태를 바꾸지 않는다', () => {
    const ctx = setup()
    ctx.logger.error.mockImplementation(() => {
      throw new Error('logger 실패')
    })
    const ghost = { ...ctx.dead, characterId: 'ghost' }

    expect(() => ctx.seams.firePlayerDeath(ghost, ctx.from, 500)).not.toThrow()

    expect(ctx.logger.error).toHaveBeenCalledTimes(1)
    expect(ctx.markCharacterDirty).not.toHaveBeenCalled()
    expect(ctx.onRoomLeft).not.toHaveBeenCalled()
    expect(ctx.combatRegistry.get('ghost')).toBeUndefined()
    expect(ctx.reviveRoom.occupants.size).toBe(0)
    expect(ctx.from.occupants.has(CHARACTER_ID)).toBe(true)
  })

  it('두 훅은 호출 시점에 사망 전 라이브 문서·전투 레지스트리 값을 본다(등록이 훅 뒤 — §3.2)', () => {
    const ctx = setup()

    ctx.seams.firePlayerDeath(ctx.dead, ctx.from, 500)

    const before: HookSnapshot = { currentRoom: FROM_ROOM_ID, experience: 100_000, hpCurrent: 0 }
    expect(ctx.seen.left).toEqual(before)
    expect(ctx.seen.entered).toEqual(before)
    expect(ctx.logger.error).not.toHaveBeenCalled()
    expectRevived(ctx)
  })
})
