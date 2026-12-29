import type { RoomNode } from 'shared'
import type { LiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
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

/** 아는 방에서 알려도 되는 것. */
export type KnownRoom = Readonly<Pick<RoomNode, 'roomId' | 'name'>>

/** 캐릭터가 아는 방이면 그 방을 돌려준다. 모르거나 없는 방이면 `undefined`다. */
export type ResolveKnownRoom = (characterId: string, roomId: number) => KnownRoom | undefined

export interface KnownRoomResolverDeps {
  /** 지역 배치. 없으면 처음부터 보이는 방을 가릴 수 없으므로 모든 방을 모름으로 본다. */
  readonly worldMap: WorldMap | undefined
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get'>
  readonly resolveRoom: (roomId: number) => RoomNode | undefined
}

/** 아는 방 리졸버를 만든다. 부를 때마다 라이브 문서의 기록을 읽는다. 미등록 캐릭터는 아는 방이 없다. */
export function createKnownRoomResolver(deps: KnownRoomResolverDeps): ResolveKnownRoom {
  const { worldMap, liveRegistry, resolveRoom } = deps
  if (worldMap === undefined) return () => undefined
  return (characterId, roomId) => {
    const character = liveRegistry.get(characterId)?.character
    if (character === undefined) return undefined
    if (!isKnownRoom(worldMap, character.exploredRooms, roomId)) return undefined
    const room = resolveRoom(roomId)
    // 방 노드를 넘기지 않는다 — 점유자 같은 라이브 상태가 클라이언트로 나갈 길을 두지 않는다.
    return room === undefined ? undefined : { roomId: room.roomId, name: room.name }
  }
}
