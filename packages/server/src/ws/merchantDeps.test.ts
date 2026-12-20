import { describe, it, expect } from 'vitest'
import type { RoomNode } from 'shared'
import type { ObjectTemplateIndex } from '../items/objectTemplate.js'
import { makeBundle, makeCharacter, makeRoom } from './combatWiring.testutil.js'
import { createLiveWorldWiring } from './liveWorldWiring.js'
import { assembleMerchantDeps } from './merchantDeps.js'

/**
 * 몬스터 상점 명령 의존 묶음 — 시전 deps·아이템 명령 묶음·템플릿 인덱스에서 받은 인스턴스를 참조 그대로 싣는다
 * (`assembleShopDeps` 선례). 재생성하지 않아야 마킹 seam·송신기·시계가 다른 명령과 같은 인스턴스다.
 */

function makeWiring() {
  const world = new Map<number, RoomNode>([[7, makeRoom(7)]])
  const h = makeBundle(world, makeCharacter('char-1', 7))
  return { ...h, wiring: createLiveWorldWiring(h.bundle) }
}

describe('assembleMerchantDeps', () => {
  it('시전 deps·아이템 명령 묶음·템플릿 인덱스의 인스턴스를 참조 그대로 싣는다', () => {
    const { wiring, bundle } = makeWiring()
    const templates: ObjectTemplateIndex = new Map()

    const deps = assembleMerchantDeps(wiring.castDeps, wiring.itemDeps, templates)

    expect(deps.liveRegistry).toBe(wiring.castDeps.liveRegistry)
    expect(deps.resolveRoom).toBe(wiring.castDeps.resolveRoom)
    expect(deps.now).toBe(wiring.castDeps.now)
    expect(deps.now).toBe(bundle.now)
    expect(deps.sendToRoom).toBe(wiring.castDeps.sendToRoom)
    expect(deps.resolveCharacterName).toBe(wiring.castDeps.resolveCharacterName)
    expect(deps.resolveActorFlags).toBe(wiring.castDeps.resolveActorFlags)
    expect(deps.logger).toBe(wiring.castDeps.logger)
    expect(deps.markCharacterDirty).toBe(wiring.itemDeps.markCharacterDirty)
    expect(deps.markObjectDirty).toBe(wiring.itemDeps.markObjectDirty)
    expect(deps.markObjectDeleted).toBe(wiring.itemDeps.markObjectDeleted)
    expect(deps.markCharacterDirtyRelocating).toBe(wiring.itemDeps.markCharacterDirtyRelocating)
    expect(deps.newObjectId).toBe(wiring.itemDeps.newObjectId)
    expect(deps.objectTemplates).toBe(templates)
  })

  it('정해진 필드만 싣는다(은신 해제·rng 없음)', () => {
    const { wiring } = makeWiring()

    const deps = assembleMerchantDeps(wiring.castDeps, wiring.itemDeps, new Map())

    expect(Object.keys(deps).sort()).toEqual(
      [
        'liveRegistry',
        'resolveRoom',
        'now',
        'sendToRoom',
        'resolveCharacterName',
        'resolveActorFlags',
        'logger',
        'markCharacterDirty',
        'markCharacterDirtyRelocating',
        'markObjectDirty',
        'markObjectDeleted',
        'newObjectId',
        'objectTemplates',
      ].sort(),
    )
  })
})
