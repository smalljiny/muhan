import { describe, it, expect } from 'vitest'
import type { RoomNode } from 'shared'
import { makeBundle, makeCharacter, makeRoom } from './combatWiring.testutil.js'
import { createLiveWorldWiring } from './liveWorldWiring.js'
import { assembleSearchTrackDeps } from './searchTrackDeps.js'

/**
 * 검색·추적 의존 묶음 — 시전 deps의 인스턴스를 참조 그대로 싣고(#3, `assembleDoorDeps` 선례), LT_SERCH·LT_TRACK
 * 대기 저장소 두 개를 새로 만든다(스펙 D6).
 */

function makeWiring() {
  const world = new Map<number, RoomNode>([[7, makeRoom(7)]])
  const h = makeBundle(world, makeCharacter('char-1', 7))
  return { ...h, wiring: createLiveWorldWiring(h.bundle) }
}

describe('assembleSearchTrackDeps', () => {
  it('시전 deps의 인스턴스를 참조 그대로 싣는다', () => {
    const { wiring, bundle } = makeWiring()

    const deps = assembleSearchTrackDeps(wiring.castDeps)

    expect(deps.liveRegistry).toBe(wiring.castDeps.liveRegistry)
    expect(deps.resolveRoom).toBe(wiring.castDeps.resolveRoom)
    expect(deps.now).toBe(wiring.castDeps.now)
    expect(deps.now).toBe(bundle.now)
    expect(deps.rng).toBe(wiring.castDeps.rng)
    expect(deps.releaseStealth).toBe(wiring.castDeps.releaseStealth)
    expect(deps.releaseStealth).toBe(wiring.releaseStealth)
    expect(deps.sendToRoom).toBe(wiring.castDeps.sendToRoom)
    expect(deps.resolveCharacterName).toBe(wiring.castDeps.resolveCharacterName)
    expect(deps.resolveActorFlags).toBe(wiring.castDeps.resolveActorFlags)
    expect(deps.logger).toBe(wiring.castDeps.logger)
  })

  it('검색·추적 대기 저장소는 서로 다른 인스턴스다', () => {
    const { wiring } = makeWiring()

    const deps = assembleSearchTrackDeps(wiring.castDeps)

    expect(deps.searchCooldowns).not.toBe(deps.trackCooldowns)
  })

  it('한쪽 저장소의 consume이 다른 쪽 remaining에 영향을 주지 않는다', () => {
    const { wiring } = makeWiring()
    const deps = assembleSearchTrackDeps(wiring.castDeps)

    deps.searchCooldowns.consume('char-1', 100, 7)

    expect(deps.searchCooldowns.remaining('char-1', 100)).toBe(7)
    expect(deps.trackCooldowns.remaining('char-1', 100)).toBe(0)

    deps.trackCooldowns.consume('char-1', 100, 3)

    expect(deps.trackCooldowns.remaining('char-1', 100)).toBe(3)
    expect(deps.searchCooldowns.remaining('char-1', 100)).toBe(7)
  })

  it('조립할 때마다 새 저장소를 만든다(조립 1회당 1쌍)', () => {
    const { wiring } = makeWiring()

    const first = assembleSearchTrackDeps(wiring.castDeps)
    const second = assembleSearchTrackDeps(wiring.castDeps)

    expect(first.searchCooldowns).not.toBe(second.searchCooldowns)
    expect(first.trackCooldowns).not.toBe(second.trackCooldowns)
  })
})
