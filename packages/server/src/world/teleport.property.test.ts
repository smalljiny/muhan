import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import type { RoomNode } from 'shared'
import { hasFlag } from './door.js'
import { makeRoom, roomFlags } from './roomFixtures.testutil.js'
import { RNOTEL } from './roomFlags.js'
import { pickTeleportRoom, teleportCandidates } from './teleport.js'

/** 공간이동 목적지 — 임의 월드에서 뽑힌 방의 조건, 굴림의 전수 대응, 입력 불변을 고정한다. */

const roomArb: fc.Arbitrary<RoomNode> = fc
  .record({
    roomId: fc.oneof(fc.integer({ min: 0, max: 9000 }), fc.constantFrom(0, 1, 8999, 9000)),
    lolevel: fc.option(fc.integer({ min: 0, max: 40 }), { nil: undefined }),
    hilevel: fc.option(fc.integer({ min: 0, max: 40 }), { nil: undefined }),
    bits: fc.uniqueArray(fc.constantFrom(RNOTEL, RNOTEL - 1, RNOTEL + 1)),
  })
  .map(({ bits, ...room }) => makeRoom({ ...room, flags: roomFlags(...bits) }))

const worldArb = fc.uniqueArray(roomArb, { selector: (room) => room.roomId, maxLength: 30 })
const levelArb = fc.integer({ min: 1, max: 40 })

/** 원본 네 조건(magic4.c:306-317)을 독립적으로 다시 쓴 술어. */
function allowed(room: RoomNode, level: number): boolean {
  if (room.roomId < 1 || room.roomId > 8999) return false
  if (hasFlag(room.flags, RNOTEL)) return false
  if ((room.lolevel ?? 0) > level) return false
  const high = room.hilevel ?? 0
  return high === 0 || level <= high
}

describe('공간이동 목적지 property', () => {
  it('뽑힌 방은 늘 네 조건을 만족하고, 맞는 방이 있으면 반드시 뽑는다', () => {
    fc.assert(
      fc.property(worldArb, levelArb, fc.nat(), (world, level, seed) => {
        const picked = pickTeleportRoom(
          teleportCandidates(world, level),
          (min, max) => min + (seed % (max - min + 1)),
        )
        expect(picked !== undefined).toBe(world.some((room) => allowed(room, level)))
        if (picked !== undefined) expect(allowed(picked, level)).toBe(true)
      }),
    )
  })

  it('굴림 1~n이 맞는 방 전체를 한 번씩 덮는다', () => {
    fc.assert(
      fc.property(worldArb, levelArb, (world, level) => {
        const candidates = teleportCandidates(world, level)
        const picked = candidates.map((_, i) => pickTeleportRoom(candidates, () => i + 1)?.roomId)
        expect(picked).toEqual(world.filter((r) => allowed(r, level)).map((r) => r.roomId))
      }),
    )
  })

  it('입력 방 목록과 방을 바꾸지 않는다', () => {
    fc.assert(
      fc.property(worldArb, levelArb, (world, level) => {
        const before = structuredClone(world)
        pickTeleportRoom(teleportCandidates(world, level), () => 1)
        expect(world).toEqual(before)
      }),
    )
  })
})
