import { describe, it, expect } from 'vitest'
import type { RoomNode } from 'shared'
import { makeBundle, makeCharacter, makeRoom } from './combatWiring.testutil.js'
import { createLiveWorldWiring } from './liveWorldWiring.js'
import { assemblePrepareDeps, assemblePushDeps, assembleRecallDeps } from './movementCommandDeps.js'

/**
 * 귀환 의존 묶음 — 이동 deps·공격 deps의 인스턴스를 참조 그대로 싣는다(새 원재료 없음, D12·#3).
 */

function makeWiring() {
  const world = new Map<number, RoomNode>([[7, makeRoom(7)]])
  const h = makeBundle(world, makeCharacter('char-1', 7))
  return { ...h, wiring: createLiveWorldWiring(h.bundle) }
}

describe('assembleRecallDeps', () => {
  it('이동 deps·공격 deps의 인스턴스를 참조 그대로 싣는다', () => {
    const { wiring, bundle } = makeWiring()
    const { moveDeps, attackDeps } = wiring

    const deps = assembleRecallDeps(moveDeps, attackDeps)

    expect(deps.liveRegistry).toBe(attackDeps.liveRegistry)
    expect(deps.combatRegistry).toBe(attackDeps.combatRegistry)
    expect(deps.sendToRoom).toBe(attackDeps.sendToRoom)
    expect(deps.logger).toBe(attackDeps.logger)
    expect(deps.tryMoveDeps).toBe(moveDeps.tryMoveDeps)
    expect(deps.markCharacterDirty).toBe(moveDeps.markCharacterDirty)
    expect(deps.now).toBe(moveDeps.now)
    expect(deps.now).toBe(bundle.now)
    expect(deps.resolveCharacterName).toBe(moveDeps.resolveCharacterName)
    expect(deps.resolveActorFlags).toBe(moveDeps.resolveActorFlags)
    expect(deps.resolveSightTraits).toBe(moveDeps.resolveSightTraits)
    expect(deps.currentHour).toBe(moveDeps.currentHour)
  })

  it('지정한 필드만 싣는다(다른 공격 deps 필드가 새지 않는다)', () => {
    const { wiring } = makeWiring()
    const deps = assembleRecallDeps(wiring.moveDeps, wiring.attackDeps)
    expect(Object.keys(deps).sort()).toEqual(
      [
        'combatRegistry',
        'currentHour',
        'liveRegistry',
        'logger',
        'markCharacterDirty',
        'now',
        'resolveActorFlags',
        'resolveCharacterName',
        'resolveKnownRoom',
        'resolveSightTraits',
        'sendToRoom',
        'tryMoveDeps',
      ].sort(),
    )
  })
})

describe('assemblePrepareDeps', () => {
  it('이동 deps·공격 deps의 인스턴스를 참조 그대로 싣는다', () => {
    const { wiring, bundle } = makeWiring()
    const { moveDeps, attackDeps } = wiring

    const deps = assemblePrepareDeps(moveDeps, attackDeps)

    expect(deps.liveRegistry).toBe(attackDeps.liveRegistry)
    expect(deps.sendToRoom).toBe(attackDeps.sendToRoom)
    expect(deps.logger).toBe(attackDeps.logger)
    expect(deps.tryMoveDeps).toBe(moveDeps.tryMoveDeps)
    expect(deps.markCharacterDirty).toBe(moveDeps.markCharacterDirty)
    expect(deps.now).toBe(moveDeps.now)
    expect(deps.now).toBe(bundle.now)
    expect(deps.resolveCharacterName).toBe(moveDeps.resolveCharacterName)
    expect(deps.resolveActorFlags).toBe(moveDeps.resolveActorFlags)
  })

  it('지정한 필드만 싣는다', () => {
    const { wiring } = makeWiring()
    const deps = assemblePrepareDeps(wiring.moveDeps, wiring.attackDeps)
    expect(Object.keys(deps).sort()).toEqual(
      [
        'liveRegistry',
        'logger',
        'markCharacterDirty',
        'now',
        'resolveActorFlags',
        'resolveCharacterName',
        'sendToRoom',
        'tryMoveDeps',
      ].sort(),
    )
  })
})

describe('assemblePushDeps', () => {
  it('이동 deps·아이템 명령 deps의 인스턴스를 참조 그대로 싣는다', () => {
    const { wiring, bundle } = makeWiring()
    const { moveDeps, itemDeps } = wiring

    const deps = assemblePushDeps(moveDeps, itemDeps)

    expect(deps.liveRegistry).toBe(itemDeps.liveRegistry)
    expect(deps.logger).toBe(itemDeps.logger)
    expect(deps.tryMoveDeps).toBe(moveDeps.tryMoveDeps)
    expect(deps.now).toBe(moveDeps.now)
    expect(deps.now).toBe(bundle.now)
  })

  it('지정한 필드만 싣는다', () => {
    const { wiring } = makeWiring()
    const deps = assemblePushDeps(wiring.moveDeps, wiring.itemDeps)
    expect(Object.keys(deps).sort()).toEqual(
      ['liveRegistry', 'logger', 'now', 'tryMoveDeps'].sort(),
    )
  })
})
