import { describe, it, expect } from 'vitest'
import type { RoomNode } from 'shared'
import { makeBundle, makeCharacter, makeRoom } from './combatWiring.testutil.js'
import { createLiveWorldWiring } from './liveWorldWiring.js'
import { assembleShopDeps } from './shopDeps.js'

/**
 * 상점 명령 의존 묶음 — 시전 deps·아이템 명령 묶음·방 번호 리졸버에서 받은 인스턴스를 참조 그대로 싣는다
 * (`assembleDoorDeps` 선례, 스펙 D8). 재생성하지 않아야 마킹 seam·송신기·시계가 다른 명령과 같은 인스턴스다.
 */

function makeWiring() {
  const world = new Map<number, RoomNode>([[7, makeRoom(7)]])
  const h = makeBundle(world, makeCharacter('char-1', 7))
  return { ...h, wiring: createLiveWorldWiring(h.bundle) }
}

describe('assembleShopDeps', () => {
  it('시전 deps·아이템 명령 묶음·방 번호 리졸버의 인스턴스를 참조 그대로 싣는다', () => {
    const { wiring, bundle, worldGraph } = makeWiring()
    const resolveRoomById = (roomId: number): RoomNode | undefined => worldGraph.get(roomId)

    const deps = assembleShopDeps(wiring.castDeps, wiring.itemDeps, resolveRoomById)

    expect(deps.liveRegistry).toBe(wiring.castDeps.liveRegistry)
    expect(deps.resolveRoom).toBe(wiring.castDeps.resolveRoom)
    expect(deps.now).toBe(wiring.castDeps.now)
    expect(deps.now).toBe(bundle.now)
    expect(deps.rng).toBe(wiring.castDeps.rng)
    expect(deps.releaseStealth).toBe(wiring.castDeps.releaseStealth)
    expect(deps.sendToRoom).toBe(wiring.castDeps.sendToRoom)
    expect(deps.resolveCharacterName).toBe(wiring.castDeps.resolveCharacterName)
    expect(deps.resolveActorFlags).toBe(wiring.castDeps.resolveActorFlags)
    expect(deps.logger).toBe(wiring.castDeps.logger)
    expect(deps.markCharacterDirty).toBe(wiring.itemDeps.markCharacterDirty)
    expect(deps.markObjectDirty).toBe(wiring.itemDeps.markObjectDirty)
    expect(deps.markObjectDeleted).toBe(wiring.itemDeps.markObjectDeleted)
    expect(deps.markCharacterDirtyRelocating).toBe(wiring.itemDeps.markCharacterDirtyRelocating)
    expect(deps.newObjectId).toBe(wiring.itemDeps.newObjectId)
    expect(deps.resolveRoomById).toBe(resolveRoomById)
  })

  it('정해진 필드만 싣는다', () => {
    const { wiring } = makeWiring()

    const deps = assembleShopDeps(wiring.castDeps, wiring.itemDeps, () => undefined)

    expect(Object.keys(deps).sort()).toEqual(
      [
        'liveRegistry',
        'resolveRoom',
        'now',
        'rng',
        'releaseStealth',
        'sendToRoom',
        'resolveCharacterName',
        'resolveActorFlags',
        'logger',
        'markCharacterDirty',
        'markCharacterDirtyRelocating',
        'markObjectDirty',
        'markObjectDeleted',
        'newObjectId',
        'resolveRoomById',
      ].sort(),
    )
  })
})
