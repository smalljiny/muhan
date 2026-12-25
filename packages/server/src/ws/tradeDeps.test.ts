import { describe, it, expect } from 'vitest'
import type { RoomNode } from 'shared'
import type { ObjectTemplateIndex } from '../items/objectTemplate.js'
import { makeBundle, makeCharacter, makeRoom } from './combatWiring.testutil.js'
import { createLiveWorldWiring } from './liveWorldWiring.js'
import { assembleTradeDeps } from './tradeDeps.js'

/**
 * 교환 명령 의존 묶음 — 시전 deps·아이템 명령 묶음·템플릿 인덱스에서 받은 인스턴스를 참조 그대로 싣는다
 * (`assembleMerchantDeps` 선례).
 */

function makeWiring() {
  const world = new Map<number, RoomNode>([[7, makeRoom(7)]])
  return createLiveWorldWiring(makeBundle(world, makeCharacter('char-1', 7)).bundle)
}

describe('assembleTradeDeps', () => {
  it('받은 인스턴스를 참조 그대로 싣는다', () => {
    const { castDeps, itemDeps } = makeWiring()
    const templates: ObjectTemplateIndex = new Map()

    const deps = assembleTradeDeps(castDeps, itemDeps, templates)

    expect(deps.liveRegistry).toBe(castDeps.liveRegistry)
    expect(deps.resolveRoom).toBe(castDeps.resolveRoom)
    expect(deps.now).toBe(castDeps.now)
    expect(deps.sendToRoom).toBe(castDeps.sendToRoom)
    expect(deps.resolveCharacterName).toBe(castDeps.resolveCharacterName)
    expect(deps.resolveActorFlags).toBe(castDeps.resolveActorFlags)
    expect(deps.logger).toBe(castDeps.logger)
    expect(deps.combatRegistry).toBe(castDeps.combatRegistry)
    expect(deps.markObjectDirty).toBe(itemDeps.markObjectDirty)
    expect(deps.markObjectDeleted).toBe(itemDeps.markObjectDeleted)
    expect(deps.markCharacterDirtyRelocating).toBe(itemDeps.markCharacterDirtyRelocating)
    expect(deps.newObjectId).toBe(itemDeps.newObjectId)
    expect(deps.objectTemplates).toBe(templates)
  })

  it('정해진 필드만 싣는다(은신 해제·굴림 없음)', () => {
    const { castDeps, itemDeps } = makeWiring()

    const deps = assembleTradeDeps(castDeps, itemDeps, new Map())

    expect(Object.keys(deps).sort()).toEqual(
      [
        'liveRegistry',
        'resolveRoom',
        'now',
        'sendToRoom',
        'resolveCharacterName',
        'resolveActorFlags',
        'logger',
        'combatRegistry',
        'markObjectDirty',
        'markObjectDeleted',
        'markCharacterDirtyRelocating',
        'newObjectId',
        'objectTemplates',
      ].sort(),
    )
  })
})
