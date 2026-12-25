import { describe, it, expect } from 'vitest'
import type { RoomNode } from 'shared'
import type { ObjectTemplateIndex } from '../items/objectTemplate.js'
import { makeBundle, makeCharacter, makeRoom } from './combatWiring.testutil.js'
import { assembleForgeDeps } from './forgeDeps.js'
import { createLiveWorldWiring } from './liveWorldWiring.js'

/**
 * 대장간 명령 의존 묶음 — 시전 deps·아이템 명령 묶음·템플릿 인덱스에서 받은 인스턴스를 참조 그대로 싣는다
 * (`assembleMerchantDeps` 선례). 무작위·대기가 원본에 없어 rng·은신 해제·대기 저장소를 싣지 않는다(D11).
 */

function makeWiring() {
  const world = new Map<number, RoomNode>([[7, makeRoom(7)]])
  const h = makeBundle(world, makeCharacter('char-1', 7))
  return { ...h, wiring: createLiveWorldWiring(h.bundle) }
}

describe('assembleForgeDeps', () => {
  it('시전 deps·아이템 명령 묶음·템플릿 인덱스의 인스턴스를 참조 그대로 싣는다', () => {
    const { wiring, bundle } = makeWiring()
    const templates: ObjectTemplateIndex = new Map()

    const deps = assembleForgeDeps(wiring.castDeps, wiring.itemDeps, templates)

    expect(deps.liveRegistry).toBe(wiring.castDeps.liveRegistry)
    expect(deps.resolveRoom).toBe(wiring.castDeps.resolveRoom)
    expect(deps.now).toBe(wiring.castDeps.now)
    expect(deps.now).toBe(bundle.now)
    expect(deps.sendToRoom).toBe(wiring.castDeps.sendToRoom)
    expect(deps.resolveCharacterName).toBe(wiring.castDeps.resolveCharacterName)
    expect(deps.resolveActorFlags).toBe(wiring.castDeps.resolveActorFlags)
    expect(deps.logger).toBe(wiring.castDeps.logger)
    expect(deps.markCharacterDirty).toBe(wiring.itemDeps.markCharacterDirty)
    expect(deps.markCharacterDirtyRelocating).toBe(wiring.itemDeps.markCharacterDirtyRelocating)
    expect(deps.markObjectDirty).toBe(wiring.itemDeps.markObjectDirty)
    expect(deps.markObjectDeleted).toBe(wiring.itemDeps.markObjectDeleted)
    expect(deps.newObjectId).toBe(wiring.itemDeps.newObjectId)
    expect(deps.objectTemplates).toBe(templates)
  })

  it('정해진 필드만 싣는다(rng·은신 해제·대기 저장소 없음)', () => {
    const { wiring } = makeWiring()

    const deps = assembleForgeDeps(wiring.castDeps, wiring.itemDeps, new Map())

    expect(deps).not.toHaveProperty('rng')
    expect(deps).not.toHaveProperty('releaseStealth')
    expect(deps).not.toHaveProperty('cooldowns')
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
