import type { WorldMap, WorldMapRegion } from '../world/worldMap.js'
import { hasExploredRoom } from './exploredRooms.js'

/**
 * 캐릭터가 아는 곳을 판정한다. 아는 방은 가 본 방과 처음부터 보이는 방이고, 아는 지역은 아는 방이
 * 하나라도 있는 지역이다. `exploredRooms`는 캐릭터 문서의 필드 그대로이며 없으면 빈 기록이다.
 */

/** 아는 방인지 본다. */
export function isKnownRoom(
  worldMap: WorldMap,
  exploredRooms: string | undefined,
  roomId: number,
): boolean {
  return (
    worldMap.initiallyVisibleRoomIds.has(roomId) || hasExploredRoom(exploredRooms ?? '', roomId)
  )
}

/** 아는 지역인지 본다. */
export function isKnownRegion(
  worldMap: WorldMap,
  exploredRooms: string | undefined,
  region: WorldMapRegion,
): boolean {
  return region.rooms.some((room) => isKnownRoom(worldMap, exploredRooms, room.id))
}

/** 아는 지역을 배치 파일의 차례로 돌려준다. */
export function knownRegions(
  worldMap: WorldMap,
  exploredRooms: string | undefined,
): WorldMapRegion[] {
  return [...worldMap.regions.values()].filter((region) =>
    isKnownRegion(worldMap, exploredRooms, region),
  )
}
