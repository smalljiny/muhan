import type { RoomNode } from 'shared'
import type { RecordExploredRoom } from '../exploration/explorationRecorder.js'
import type { WorldMap } from '../world/worldMap.js'
import type { CastHandlerDeps } from './handlers/combatHandlerDeps.js'

/** 지역 지도가 시전 deps에서 고르는 것 — 라이브 조회, 현재 방, 시야 입력, 아는 방 리졸버. */
type MapCastDeps = Pick<
  CastHandlerDeps,
  'liveRegistry' | 'resolveRoom' | 'resolveActorFlags' | 'resolveSightTraits' | 'resolveKnownRoom'
>

/**
 * 지역 지도 명령(`map:view`) 의존 묶음(region-map-exploration 스펙 §3.4).
 *
 * 시야 입력과 아는 방 리졸버는 방 화면이 쓰는 것과 같은 인스턴스다. 지도와 방 화면의 판정이 갈리지 않는다.
 *
 * 라우터 모듈을 import하지 않는다(순환 방지, `doorDeps.ts` 선례).
 */
export type MapHandlerDeps = MapCastDeps & {
  readonly worldMap: WorldMap
  readonly resolveRoomById: (roomId: number) => RoomNode | undefined
  readonly currentHour: () => number
  /** 지도를 열 때 지금 방을 적는 기록기(던지지 않는다). */
  readonly recordExploredRoom: RecordExploredRoom
}

/** 지역 지도 명령 묶음을 조립한다. 지역 배치가 없으면 `undefined`(명령 미등록)다. 기록기는 배치와 함께 있거나 없다. */
export function assembleMapDeps(
  castDeps: MapCastDeps,
  currentHour: () => number,
  resolveRoomById: MapHandlerDeps['resolveRoomById'],
  worldMap: WorldMap | undefined,
  recordExploredRoom: RecordExploredRoom | undefined,
): MapHandlerDeps | undefined {
  if (worldMap === undefined || recordExploredRoom === undefined) return undefined
  return {
    liveRegistry: castDeps.liveRegistry,
    resolveRoom: castDeps.resolveRoom,
    resolveActorFlags: castDeps.resolveActorFlags,
    resolveSightTraits: castDeps.resolveSightTraits,
    resolveKnownRoom: castDeps.resolveKnownRoom,
    worldMap,
    resolveRoomById,
    currentHour,
    recordExploredRoom,
  }
}
