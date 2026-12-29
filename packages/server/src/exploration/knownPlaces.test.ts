import { describe, expect, it } from 'vitest'
import { loadWorldMap } from '../world/worldMap.js'
import { addExploredRoom } from './exploredRooms.js'
import { isKnownRegion, isKnownRoom, knownRegions } from './knownPlaces.js'

const worldMap = loadWorldMap()

/** 86번 방의 출구 `수련장`이 가는 방. 처음부터 보이는 지역 밖이다. */
const HIDDEN_ROOM = 200

const knownRoomIds = (exploredRooms: string | undefined): number[] =>
  [...worldMap.placeByRoomId.keys()].filter((id) => isKnownRoom(worldMap, exploredRooms, id))

const regionOf = (roomId: number) => {
  const region = worldMap.regions.get(worldMap.placeByRoomId.get(roomId)?.regionId ?? -1)
  if (region === undefined) throw new Error(`지역이 없는 방: ${roomId}`)
  return region
}

describe('knownPlaces', () => {
  it.each([
    ['필드 없음', undefined],
    ['빈 문자열', ''],
  ])('빈 기록(%s)이면 아는 방 121개, 아는 지역 6개다', (_label, exploredRooms) => {
    expect(knownRoomIds(exploredRooms)).toHaveLength(121)
    expect(knownRegions(worldMap, exploredRooms)).toHaveLength(6)
    expect(isKnownRoom(worldMap, exploredRooms, HIDDEN_ROOM)).toBe(false)
    expect(isKnownRegion(worldMap, exploredRooms, regionOf(HIDDEN_ROOM))).toBe(false)
  })

  it('다른 지역의 방 하나를 더하면 그 방과 그 지역만 더 안다', () => {
    const exploredRooms = addExploredRoom('', HIDDEN_ROOM)
    expect(knownRoomIds(exploredRooms)).toHaveLength(122)
    expect(isKnownRoom(worldMap, exploredRooms, HIDDEN_ROOM)).toBe(true)

    const regions = knownRegions(worldMap, exploredRooms)
    expect(regions).toHaveLength(7)
    expect(regions).toContain(regionOf(HIDDEN_ROOM))
    expect(isKnownRegion(worldMap, exploredRooms, regionOf(HIDDEN_ROOM))).toBe(true)
  })

  it('처음부터 보이는 방을 기록에 더해도 아는 곳이 늘지 않는다', () => {
    const exploredRooms = addExploredRoom('', 1001)
    expect(knownRoomIds(exploredRooms)).toHaveLength(121)
    expect(knownRegions(worldMap, exploredRooms)).toHaveLength(6)
  })

  it('배치에 없는 방 번호는 모르는 방이다', () => {
    expect(isKnownRoom(worldMap, '', -1)).toBe(false)
    expect(isKnownRoom(worldMap, '', 9001)).toBe(false)
  })
})
