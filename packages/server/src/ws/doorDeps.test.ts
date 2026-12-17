import { describe, it, expect } from 'vitest'
import type { RoomNode } from 'shared'
import { makeBundle, makeCharacter, makeRoom } from './combatWiring.testutil.js'
import { createLiveWorldWiring } from './liveWorldWiring.js'
import { assembleDoorDeps } from './doorDeps.js'
import { createPickCooldowns } from './pickCooldowns.js'

/**
 * 문 명령 의존 묶음 — 시전 deps와 아이템 명령 묶음에서 받은 인스턴스를 참조 그대로 싣는다(#3, 플랜 P3).
 * 시계는 묶음의 `now`(boot의 worldClock.currentTick)라 입장 훅의 재닫힘 판정과 같은 도메인이다(스펙 §3.3).
 */

function makeWiring() {
  const world = new Map<number, RoomNode>([[7, makeRoom(7)]])
  const h = makeBundle(world, makeCharacter('char-1', 7))
  return { ...h, wiring: createLiveWorldWiring(h.bundle) }
}

describe('assembleDoorDeps', () => {
  it('시전 deps·아이템 명령 묶음의 인스턴스를 참조 그대로 싣는다', () => {
    const { wiring, bundle } = makeWiring()

    const pickCooldowns = createPickCooldowns()

    const deps = assembleDoorDeps(wiring.castDeps, wiring.itemDeps, pickCooldowns)

    expect(deps.liveRegistry).toBe(wiring.castDeps.liveRegistry)
    expect(deps.resolveRoom).toBe(wiring.castDeps.resolveRoom)
    expect(deps.now).toBe(wiring.castDeps.now)
    expect(deps.now).toBe(bundle.now)
    expect(deps.rng).toBe(wiring.castDeps.rng)
    expect(deps.releaseStealth).toBe(wiring.releaseStealth)
    expect(deps.sendToRoom).toBe(wiring.castDeps.sendToRoom)
    expect(deps.resolveCharacterName).toBe(wiring.castDeps.resolveCharacterName)
    expect(deps.resolveActorFlags).toBe(wiring.castDeps.resolveActorFlags)
    expect(deps.logger).toBe(wiring.castDeps.logger)
    expect(deps.markObjectDirty).toBe(wiring.itemDeps.markObjectDirty)
    expect(deps.pickCooldowns).toBe(pickCooldowns)
  })
})
