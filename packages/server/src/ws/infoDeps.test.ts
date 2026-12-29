import { describe, it, expect } from 'vitest'
import type { RoomNode } from 'shared'
import { makeBundle, makeCharacter, makeRoom } from './combatWiring.testutil.js'
import { assembleInfoDeps, systemWallClockMs } from './infoDeps.js'
import { createLiveWorldWiring } from './liveWorldWiring.js'

/**
 * 정보 명령 의존 묶음 — 시전 deps의 인스턴스와 이동 deps의 게임 시각을 참조 그대로 싣는다(`assembleMerchantDeps`
 * 선례). 벽시계는 새 seam이며 기본값은 `Date.now()`다(계획 P8). 봐(look)는 방 번호 해석(`resolveRoomById`)을 새
 * 인자로 받는다(info-look-target 계획 P5).
 */

function makeWiring() {
  const world = new Map<number, RoomNode>([[7, makeRoom(7)]])
  const h = makeBundle(world, makeCharacter('char-1', 7))
  const resolveRoomById = (roomId: number): RoomNode | undefined => world.get(roomId)
  return { ...h, wiring: createLiveWorldWiring(h.bundle), resolveRoomById }
}

describe('assembleInfoDeps', () => {
  it('시전 deps·게임 시각·방 번호 해석·벽시계를 참조 그대로 싣는다', () => {
    const { wiring, bundle, resolveRoomById } = makeWiring()
    const currentHour = wiring.moveDeps.tryMoveDeps.currentHour
    const wallClockMs = (): number => 1766188800000

    const deps = assembleInfoDeps(wiring.castDeps, currentHour, resolveRoomById, wallClockMs)

    expect(deps.liveRegistry).toBe(wiring.castDeps.liveRegistry)
    expect(deps.combatRegistry).toBe(wiring.castDeps.combatRegistry)
    expect(deps.resolveRoom).toBe(wiring.castDeps.resolveRoom)
    expect(deps.resolveRoomCreature).toBe(wiring.castDeps.resolveRoomCreature)
    expect(deps.now).toBe(wiring.castDeps.now)
    expect(deps.now).toBe(bundle.now)
    expect(deps.logger).toBe(wiring.castDeps.logger)
    expect(deps.resolveRoomPlayer).toBe(wiring.castDeps.resolveRoomPlayer)
    expect(deps.resolveCharacterName).toBe(wiring.castDeps.resolveCharacterName)
    expect(deps.resolveActorFlags).toBe(wiring.castDeps.resolveActorFlags)
    expect(deps.sendToRoom).toBe(wiring.castDeps.sendToRoom)
    expect(deps.resolveRoomById).toBe(resolveRoomById)
    expect(deps.currentHour).toBe(currentHour)
    expect(deps.wallClockMs).toBe(wallClockMs)
  })

  it('벽시계를 생략하면 시스템 벽시계를 싣는다', () => {
    const { wiring, resolveRoomById } = makeWiring()

    const deps = assembleInfoDeps(wiring.castDeps, () => 0, resolveRoomById)

    expect(deps.wallClockMs).toBe(systemWallClockMs)
  })

  it('정해진 필드만 싣는다', () => {
    const { wiring, resolveRoomById } = makeWiring()

    const deps = assembleInfoDeps(wiring.castDeps, () => 0, resolveRoomById)

    expect(Object.keys(deps).sort()).toEqual(
      [
        'liveRegistry',
        'combatRegistry',
        'resolveRoom',
        'resolveRoomCreature',
        'now',
        'logger',
        'resolveRoomPlayer',
        'resolveCharacterName',
        'resolveActorFlags',
        'resolveSightTraits',
        'resolveKnownRoom',
        'sendToRoom',
        'resolveRoomById',
        'currentHour',
        'wallClockMs',
      ].sort(),
    )
  })
})

describe('systemWallClockMs', () => {
  it('호출 전후 Date.now() 사이의 epoch ms를 돌려준다', () => {
    const before = Date.now()
    const value = systemWallClockMs()
    const after = Date.now()

    expect(value).toBeGreaterThanOrEqual(before)
    expect(value).toBeLessThanOrEqual(after)
  })
})
