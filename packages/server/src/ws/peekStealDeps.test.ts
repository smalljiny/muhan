import { describe, it, expect } from 'vitest'
import type { RoomNode } from 'shared'
import { makeBundle, makeCharacter, makeRoom } from './combatWiring.testutil.js'
import { createLiveWorldWiring } from './liveWorldWiring.js'
import { assemblePeekStealDeps } from './peekStealDeps.js'

/**
 * 엿봐·훔쳐 의존 묶음 — 시전 deps와 아이템 명령 묶음의 인스턴스를 참조 그대로 싣고(liveWorldWiring 불변식 #3),
 * LT_PEEKS·LT_STEAL 대기 저장소 두 개를 새로 만든다(기준 문서 구성 요소·PS5).
 */

function makeWiring() {
  const world = new Map<number, RoomNode>([[7, makeRoom(7)]])
  const h = makeBundle(world, makeCharacter('char-1', 7))
  return { ...h, wiring: createLiveWorldWiring(h.bundle) }
}

describe('assemblePeekStealDeps', () => {
  it('시전 deps의 인스턴스를 참조 그대로 싣는다', () => {
    const { wiring, bundle } = makeWiring()
    const { castDeps, itemDeps } = wiring

    const deps = assemblePeekStealDeps(castDeps, itemDeps)

    expect(deps.liveRegistry).toBe(castDeps.liveRegistry)
    expect(deps.resolveRoom).toBe(castDeps.resolveRoom)
    expect(deps.resolveRoomCreature).toBe(castDeps.resolveRoomCreature)
    expect(deps.resolveRoomPlayer).toBe(castDeps.resolveRoomPlayer)
    expect(deps.now).toBe(castDeps.now)
    expect(deps.now).toBe(bundle.now)
    expect(deps.rng).toBe(castDeps.rng)
    expect(deps.releaseStealth).toBe(castDeps.releaseStealth)
    expect(deps.releaseStealth).toBe(wiring.releaseStealth)
    expect(deps.releaseInvisibility).toBe(castDeps.releaseInvisibility)
    expect(deps.sendToRoom).toBe(castDeps.sendToRoom)
    expect(deps.sendToCharacter).toBe(castDeps.sendToCharacter)
    expect(deps.resolveCharacterName).toBe(castDeps.resolveCharacterName)
    expect(deps.resolveActorFlags).toBe(castDeps.resolveActorFlags)
    expect(deps.logger).toBe(castDeps.logger)
  })

  it('아이템 명령 묶음의 마킹·_id 생성기·방 뷰 입력을 참조 그대로 싣는다', () => {
    const { wiring } = makeWiring()
    const { castDeps, itemDeps } = wiring

    const deps = assemblePeekStealDeps(castDeps, itemDeps)

    expect(deps.markObjectDirty).toBe(itemDeps.markObjectDirty)
    expect(deps.newObjectId).toBe(itemDeps.newObjectId)
    expect(deps.resolveSightTraits).toBe(itemDeps.resolveSightTraits)
    expect(deps.currentHour).toBe(itemDeps.currentHour)
  })

  it('엿봐·훔쳐 대기 저장소는 서로 다른 인스턴스다', () => {
    const { wiring } = makeWiring()

    const deps = assemblePeekStealDeps(wiring.castDeps, wiring.itemDeps)

    expect(deps.peekCooldowns).not.toBe(deps.stealCooldowns)
  })

  it('한쪽 저장소의 consume이 다른 쪽 remaining에 영향을 주지 않는다', () => {
    const { wiring } = makeWiring()
    const deps = assemblePeekStealDeps(wiring.castDeps, wiring.itemDeps)

    deps.peekCooldowns.consume('char-1', 100, 5)

    expect(deps.peekCooldowns.remaining('char-1', 100)).toBe(5)
    expect(deps.stealCooldowns.remaining('char-1', 100)).toBe(0)

    deps.stealCooldowns.consume('char-1', 100, 3)

    expect(deps.stealCooldowns.remaining('char-1', 100)).toBe(3)
    expect(deps.peekCooldowns.remaining('char-1', 100)).toBe(5)
  })

  it('조립할 때마다 새 저장소를 만든다(조립 1회당 1쌍)', () => {
    const { wiring } = makeWiring()

    const first = assemblePeekStealDeps(wiring.castDeps, wiring.itemDeps)
    const second = assemblePeekStealDeps(wiring.castDeps, wiring.itemDeps)

    expect(first.peekCooldowns).not.toBe(second.peekCooldowns)
    expect(first.stealCooldowns).not.toBe(second.stealCooldowns)
  })

  it('정해진 필드만 싣는다', () => {
    const { wiring } = makeWiring()

    const deps = assemblePeekStealDeps(wiring.castDeps, wiring.itemDeps)

    expect(Object.keys(deps).sort()).toEqual(
      [
        'liveRegistry',
        'resolveRoom',
        'resolveRoomCreature',
        'resolveRoomPlayer',
        'now',
        'rng',
        'releaseStealth',
        'releaseInvisibility',
        'sendToRoom',
        'sendToCharacter',
        'resolveCharacterName',
        'resolveActorFlags',
        'logger',
        'markObjectDirty',
        'newObjectId',
        'resolveSightTraits',
        'resolveKnownRoom',
        'currentHour',
        'peekCooldowns',
        'stealCooldowns',
      ].sort(),
    )
  })
})
