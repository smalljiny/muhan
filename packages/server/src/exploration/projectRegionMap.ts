import type { ExitEdge, MapExit, MapResultEvent, MapRoom, RoomNode } from 'shared'
import type { WorldMap, WorldMapRegion } from '../world/worldMap.js'
import { revealExit, type ExitViewer } from './revealExit.js'

export interface RegionMapSources {
  readonly worldMap: WorldMap
  readonly resolveRoom: (roomId: number) => RoomNode | undefined
  /** 지도를 보는 사람. 무엇을 아는지와 투명한 것을 보는지를 여기서만 읽는다. */
  readonly viewer: ExitViewer
}

/**
 * 지역 하나를 보는 사람이 아는 만큼만 담은 지도로 바꾼다(region-map-exploration 스펙 §3.3).
 *
 * 아는 방만 싣고, 출구 너머는 출구마다 `revealExit`로 정한다. 모르는 방이 있다는 것은 아는 방의 출구로만 드러난다.
 * 빠진 방의 수는 싣지 않는다.
 */
export function projectRegionMap(
  region: WorldMapRegion,
  sources: RegionMapSources,
): MapResultEvent['region'] {
  const { resolveRoom, viewer } = sources
  const rooms = region.rooms.flatMap(({ id, x, y }): MapRoom[] => {
    const room = viewer.knownRoom(id) === undefined ? undefined : resolveRoom(id)
    if (room === undefined) return []
    const exits = room.exits.flatMap((exit) => projectExit(region, id, exit, sources) ?? [])
    return [{ roomId: id, name: room.name, longDesc: room.longDesc, x, y, exits }]
  })
  return { id: region.id, name: region.name, rooms }
}

/** `region`에 속한 `roomId`번 방의 출구 하나. 감추는 출구는 `undefined`다. */
function projectExit(
  region: WorldMapRegion,
  roomId: number,
  exit: ExitEdge,
  { worldMap, viewer }: RegionMapSources,
): MapExit | undefined {
  const { name, targetRoomId } = exit
  const reveal = revealExit(exit, viewer)
  if (reveal.kind === 'hidden') return undefined
  const targetRegionId = worldMap.placeByRoomId.get(targetRoomId)?.regionId
  if (reveal.kind === 'known' && targetRegionId === region.id) {
    return { kind: 'room', name, roomId: reveal.room.roomId }
  }
  // 이름이 같은 출구가 여럿일 수 있어 도착 방까지 견준다
  const marker = region.exitMarkers.find(
    (it) => it.room === roomId && it.exit === name && it.to === targetRoomId,
  )
  // 같은 지역의 모르는 방과 이어진 방이 없는 출구에는 표가 없다. 다른 지역인데 표가 없으면 덜 알리는 쪽을 고른다
  if (marker === undefined) return { kind: 'unknown', name }
  const target =
    reveal.kind === 'known' && targetRegionId !== undefined
      ? worldMap.regions.get(targetRegionId)
      : undefined
  const to = target === undefined ? null : { id: target.id, name: target.name }
  return { kind: 'region', name, x: marker.x, y: marker.y, to }
}
