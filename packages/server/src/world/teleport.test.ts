import { describe, expect, it, vi } from 'vitest'
import type { RoomNode } from 'shared'
import { flagsHex, makeRoom, roomFlags } from './roomFixtures.testutil.js'
import { PRMAGI } from './hexFlags.js'
import { RNOTEL } from './roomFlags.js'
import { isTeleportResisted, pickTeleportRoom, teleportCandidates } from './teleport.js'

/**
 * 공간이동(축지법) 목적지 후보·추첨·저항 — 원본 magic4.c:306-317(목적지 네 조건)과 :341-347(저항)의 경계를 고정한다.
 */

const LEVEL = 30

const candidateIds = (rooms: readonly RoomNode[], level = LEVEL): number[] =>
  teleportCandidates(rooms, level).map((room) => room.roomId)

describe('teleportCandidates — 방 번호 범위(1~8999)', () => {
  it.each([
    [0, false],
    [1, true],
    [8999, true],
    [9000, false],
  ])('방 %i는 후보 여부가 %s다', (roomId, included) => {
    expect(candidateIds([makeRoom({ roomId })])).toEqual(included ? [roomId] : [])
  })
})

describe('teleportCandidates — 레벨 제한(시전자 레벨)', () => {
  it.each([
    ['레벨 = lolevel', { lolevel: LEVEL }, true],
    ['레벨이 lolevel보다 한 칸 아래', { lolevel: LEVEL + 1 }, false],
    ['레벨 = hilevel', { hilevel: LEVEL }, true],
    ['레벨이 hilevel보다 한 칸 위', { hilevel: LEVEL - 1 }, false],
    ['hilevel 0은 상한 없음', { hilevel: 0 }, true],
    ['제한 필드 없음', {}, true],
  ])('%s', (_name, overrides, included) => {
    expect(candidateIds([makeRoom({ roomId: 7, ...overrides })])).toEqual(included ? [7] : [])
  })
})

describe('teleportCandidates — RNOTEL', () => {
  it('RNOTEL은 비트 12다(mtype.h:313)', () => {
    expect(RNOTEL).toBe(12)
  })

  it('RNOTEL 방만 빼고 입력 순서를 지킨다', () => {
    const rooms = [
      makeRoom({ roomId: 3 }),
      makeRoom({ roomId: 2, flags: roomFlags(RNOTEL) }),
      makeRoom({ roomId: 1, flags: roomFlags(RNOTEL - 1, RNOTEL + 1) }),
    ]
    expect(candidateIds(rooms)).toEqual([3, 1])
  })

  it('방이 없으면 빈 목록이다', () => {
    expect(candidateIds([])).toEqual([])
  })
})

describe('pickTeleportRoom', () => {
  const rooms = [10, 20, 30].map((roomId) => makeRoom({ roomId }))

  it('후보가 없으면 굴리지 않고 undefined다', () => {
    const rng = vi.fn(() => 1)
    expect(pickTeleportRoom([], rng)).toBeUndefined()
    expect(rng).not.toHaveBeenCalled()
  })

  it.each([
    [1, 10],
    [3, 30],
  ])('굴림 %i이면 방 %i이고 rng(1, n)을 한 번만 부른다', (roll, roomId) => {
    const rng = vi.fn(() => roll)
    expect(pickTeleportRoom(rooms, rng)?.roomId).toBe(roomId)
    expect(rng.mock.calls).toEqual([[1, 3]])
  })
})

describe('isTeleportResisted', () => {
  const RESIST = flagsHex(PRMAGI)

  it.each([
    // 단계 = ⌊(레벨+3)/4⌋. 레벨 1은 1단계, 20은 5단계, 21은 6단계다.
    ['단계 차 4면 저항한다', 20, 1, RESIST, true],
    ['단계 차 5면 저항하지 못한다', 21, 1, RESIST, false],
    ['시전자가 더 낮아도 저항한다', 1, 100, RESIST, true],
    ['시전자 레벨 127은 저항 대상이다', 127, 127, RESIST, true],
    ['시전자 레벨 128부터 저항하지 못한다', 128, 128, RESIST, false],
    ['보마진이 없으면 저항하지 못한다', 20, 1, flagsHex(), false],
  ])('%s', (_name, casterLevel, targetLevel, targetFlags, resisted) => {
    expect(isTeleportResisted({ casterLevel, targetLevel, targetFlags })).toBe(resisted)
  })
})
