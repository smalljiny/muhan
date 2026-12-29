import { knownRegions } from '../../exploration/knownPlaces.js'
import { projectRegionMap } from '../../exploration/projectRegionMap.js'
import { detectsInvisible } from '../../world/occupantVisibility.js'
import { RECALL_ROOM_ID } from '../../world/recall.js'
import { createRoomSightJudge } from '../../world/roomSightJudge.js'
import type { CommandHandler } from '../commandHandler.js'
import type { MapHandlerDeps } from '../mapDeps.js'
import { resolveLiveScope } from './itemHandlerCommon.js'
import { ruleRejected } from './itemUseCommon.js'

/** 모르는 지역과 없는 지역에 똑같이 보내는 거부. 둘을 가르는 말이나 로그를 더하지 않는다. */
const UNKNOWN_REGION_MESSAGE = '그런 지역은 알지 못합니다.'

/** 지금 있는 곳을 알 수 없을 때 보내는 지역(`상가 1층`)에 속한 방 — 광장이다. */
const FALLBACK_ROOM_ID = RECALL_ROOM_ID

/**
 * 지역 지도(`map:view`) 핸들러(region-map-exploration 스펙 §3.3·§3.4). 답은 요청한 사람에게만 돌려준다.
 *
 * 1. 지금 방을 가 본 방으로 기록한다(보일 때만). 투영보다 먼저라 방금 불을 켠 방도 지도에 나온다.
 * 2. 지금 있는 곳을 알 수 있는지 정한다. 방이 보이지 않거나, 아는 방이 아니거나(기록 실패), 배치에 없으면 지금 방
 *    번호를 싣지 않는다.
 * 3. 지역을 고른다. 지정한 지역, 지금 있는 지역, `상가 1층`의 순서다.
 * 4. 고른 지역을 아는 지역에서만 찾는다.
 */
export function createMapViewHandler(deps: MapHandlerDeps): CommandHandler {
  const { worldMap } = deps
  const regionIdOf = (roomId: number): number | undefined =>
    worldMap.placeByRoomId.get(roomId)?.regionId
  return (command, { characterId }) => {
    // defensive narrow — 라우터는 map:view에만 이 핸들러를 연결한다.
    if (command.type !== 'map:view') return undefined
    const scope = resolveLiveScope(deps, characterId, command.id)
    if (!scope.ok) return scope.error
    const { room } = scope
    deps.recordExploredRoom(room, characterId)
    const knownRoom = (roomId: number) => deps.resolveKnownRoom(characterId, roomId)
    const sightJudge = createRoomSightJudge(room, deps)
    const sight = sightJudge.judge(characterId)
    const isLocated =
      sight === 'clear' &&
      regionIdOf(room.roomId) !== undefined &&
      knownRoom(room.roomId) !== undefined
    const currentRoomId = isLocated ? room.roomId : undefined
    const regionId = command.regionId ?? regionIdOf(currentRoomId ?? FALLBACK_ROOM_ID)

    const known = knownRegions(worldMap, scope.live.character.exploredRooms)
    const region = known.find(({ id }) => id === regionId)
    if (region === undefined) return ruleRejected(UNKNOWN_REGION_MESSAGE, command.id)
    return {
      type: 'map:result',
      region: projectRegionMap(region, {
        worldMap,
        resolveRoom: deps.resolveRoomById,
        viewer: {
          // 눈이 멀면 투명한 것도 볼 수 없다
          seesInvisible: sight !== 'blind' && detectsInvisible(sightJudge.flagsOf(characterId)),
          knownRoom,
        },
      }),
      knownRegions: known.map(({ id, name }) => ({ id, name })),
      ...(currentRoomId === undefined ? {} : { currentRoomId }),
    }
  }
}
