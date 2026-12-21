import { describe, it, expect } from 'vitest'
import type { RoomNode } from 'shared'
import { makeBundle, makeCharacter, makeRoom } from './combatWiring.testutil.js'
import { createLiveWorldWiring } from './liveWorldWiring.js'
import { assembleRenameRememberDeps } from './renameRememberDeps.js'

/**
 * 명명·기억 명령 의존 묶음 — 아이템 명령 묶음의 인스턴스를 참조 그대로 싣는다(스펙 §3.3, liveWorldWiring
 * 불변식 #3). 원본에 무작위·대기·은신 해제가 없어 그 seam을 싣지 않는다(D11).
 */

function makeWiring() {
  const world = new Map<number, RoomNode>([[7, makeRoom(7)]])
  const h = makeBundle(world, makeCharacter('char-1', 7))
  return createLiveWorldWiring(h.bundle)
}

describe('assembleRenameRememberDeps', () => {
  it('아이템 명령 묶음의 레지스트리·시계·리졸버·송신기·물건 마킹을 참조 그대로 싣는다', () => {
    const { itemDeps } = makeWiring()

    const deps = assembleRenameRememberDeps(itemDeps)

    expect(deps.liveRegistry).toBe(itemDeps.liveRegistry)
    expect(deps.resolveRoom).toBe(itemDeps.resolveRoom)
    expect(deps.now).toBe(itemDeps.now)
    expect(deps.logger).toBe(itemDeps.logger)
    expect(deps.resolveCharacterName).toBe(itemDeps.resolveCharacterName)
    expect(deps.resolveActorFlags).toBe(itemDeps.resolveActorFlags)
    expect(deps.sendToRoom).toBe(itemDeps.sendToRoom)
    expect(deps.markObjectDirty).toBe(itemDeps.markObjectDirty)
  })

  it('정해진 필드만 싣는다(rng·은신 해제·캐릭터 마킹·대기 저장소 없음)', () => {
    const { itemDeps } = makeWiring()

    const deps = assembleRenameRememberDeps(itemDeps)

    expect(deps).not.toHaveProperty('rng')
    expect(deps).not.toHaveProperty('releaseStealth')
    expect(deps).not.toHaveProperty('markCharacterDirty')
    expect(deps).not.toHaveProperty('cooldowns')
    expect(Object.keys(deps).sort()).toEqual(
      [
        'liveRegistry',
        'resolveRoom',
        'now',
        'logger',
        'resolveCharacterName',
        'resolveActorFlags',
        'sendToRoom',
        'markObjectDirty',
      ].sort(),
    )
  })
})
