import type { RoomNode } from 'shared'
import type { LiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../world/markCharacterDirty.js'
import { createRoomSightJudge, type RoomSightSources } from '../world/roomSightJudge.js'
import type { WorldMap } from '../world/worldMap.js'
import { isolateCall, safeLogError, type IsolateLogger } from '../ws/isolate.js'
import { addExploredRoom } from './exploredRooms.js'
import { isKnownRoom } from './knownPlaces.js'

/**
 * 캐릭터가 지금 있는 방을 가 본 방으로 기록한다. 이미 아는 방이거나 방이 보이지 않으면 아무것도 하지 않는다.
 * 던지지 않는다. 실패는 로그로 남기므로 부르는 쪽은 격리하지 않아도 된다.
 *
 * 방은 인자로 받은 것을 쓴다. 진입 훅이 불릴 때 문서의 `currentRoom`은 아직 옛 방이다.
 */
export type RecordExploredRoom = (room: RoomNode, characterId: string) => void

export interface ExplorationRecorderDeps {
  readonly worldMap: WorldMap
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get'>
  readonly sightSources: RoomSightSources
  readonly markCharacterDirty: MarkCharacterDirty
  readonly logger: IsolateLogger
}

/**
 * 가 본 방 기록기를 만든다.
 *
 * 등록된 문서의 `exploredRooms`를 제자리에서 바꾼다(`currentRoom`과 같은 예외). 새 문서로 바꿔 등록하면 접속
 * 경로가 이미 돌려준 엔트리가 낡는다. 부른 뒤에 부르기 전의 문서로 만든 새 문서를 등록하면 기록이 사라지므로,
 * 그런 경로(사망 부활)는 새 문서를 등록한 뒤에 부른다.
 *
 * 저장 표시는 새로 적었을 때만 한다. 접속 경로에는 표시하는 다른 곳이 없다.
 */
export function createExplorationRecorder(deps: ExplorationRecorderDeps): RecordExploredRoom {
  const { worldMap, liveRegistry, sightSources, markCharacterDirty } = deps
  const logError = safeLogError(deps.logger)
  return (room, characterId) => {
    const { roomId } = room
    isolateCall(logError, { characterId, roomId }, '가 본 방 기록 실패', () => {
      const character = liveRegistry.get(characterId)?.character
      if (character === undefined) return
      if (isKnownRoom(worldMap, character.exploredRooms, roomId)) return
      if (createRoomSightJudge(room, sightSources).judge(characterId) !== 'clear') return
      const before = character.exploredRooms ?? ''
      const after = addExploredRoom(before, roomId)
      if (after === before) return
      character.exploredRooms = after
      markCharacterDirty(characterId, character)
    })
  }
}
