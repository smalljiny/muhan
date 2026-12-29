import { ROOM_ID_MAX, loadWorldFile } from 'shared'
import { z } from 'zod'

/**
 * 지역 배치 파일(`data/world/map.json`)을 읽어 색인한다. 파일은 `packages/port/buildWorldMap.js`가 만든다.
 *
 * 지역 번호는 방이 늘면 바뀔 수 있는 순번이다. 저장하는 문서에 적지 않는다.
 */

const WORLD_MAP_FILE = 'map.json'

const roomIdSchema = z.int().min(0).max(ROOM_ID_MAX)

const mapRoomSchema = z.strictObject({ id: roomIdSchema, x: z.int(), y: z.int() }).readonly()

/** 다른 지역으로 가는 출구의 표. `room`의 출구 `exit`가 `to`로 가고, 표는 (x, y)에 그린다. */
const exitMarkerSchema = z
  .strictObject({
    room: roomIdSchema,
    exit: z.string().min(1),
    to: roomIdSchema,
    x: z.int(),
    y: z.int(),
  })
  .readonly()

// 모든 접속자가 함께 쓰는 값이라 안쪽까지 읽기 전용이다
const mapRegionSchema = z
  .strictObject({
    id: z.int().min(0),
    name: z.string().min(1),
    initiallyVisible: z.boolean(),
    rooms: z.array(mapRoomSchema).min(1).readonly(),
    exitMarkers: z.array(exitMarkerSchema).readonly(),
  })
  .readonly()

const worldMapFileSchema = z.strictObject({ regions: z.array(mapRegionSchema).min(1) })

/** 지역 하나 — 번호, 이름, 방의 자리, 다른 지역으로 가는 출구 표. */
export type WorldMapRegion = z.infer<typeof mapRegionSchema>

/** 방이 놓인 지역과 그 안의 자리. */
interface RoomPlace {
  readonly regionId: number
  readonly x: number
  readonly y: number
}

/** 부팅 때 한 번 만들고 고치지 않는 지역 배치의 색인. */
export interface WorldMap {
  /** 지역 번호 → 지역. 차례는 파일의 차례다. */
  readonly regions: ReadonlyMap<number, WorldMapRegion>
  /** 방 번호 → 지역과 자리. */
  readonly placeByRoomId: ReadonlyMap<number, RoomPlace>
  /** 가 보지 않아도 처음부터 보이는 방. */
  readonly initiallyVisibleRoomIds: ReadonlySet<number>
}

function parseRegions(raw: unknown): readonly WorldMapRegion[] {
  const result = worldMapFileSchema.safeParse(raw)
  if (!result.success) {
    throw new Error(
      `world 파일 형식이 틀렸습니다: ${WORLD_MAP_FILE}\n${z.prettifyError(result.error)}`,
      { cause: result.error },
    )
  }
  return result.data.regions
}

/** 출구 표가 자기 지역의 방에서 나와 다른 지역의 방으로 가는지 본다. */
function assertMarkersResolve({ regions, placeByRoomId }: WorldMap): void {
  for (const region of regions.values()) {
    for (const { room, exit, to } of region.exitMarkers) {
      const label = `${WORLD_MAP_FILE}의 출구 표(${room}번 방 '${exit}')`
      if (placeByRoomId.get(room)?.regionId !== region.id) {
        throw new Error(`${label}가 지역 ${region.id}의 방을 가리키지 않습니다`)
      }
      const target = placeByRoomId.get(to)
      if (target === undefined) throw new Error(`${label}가 없는 방으로 갑니다: ${to}번 방`)
      if (target.regionId === region.id) {
        throw new Error(`${label}가 같은 지역의 방으로 갑니다: ${to}번 방`)
      }
    }
  }
}

/**
 * 지역 목록을 색인한다.
 *
 * @throws 지역 번호나 방 번호가 겹치거나, 출구 표가 가리키는 방이 맞지 않으면 까닭을 담은 에러
 */
export function indexRegions(source: readonly WorldMapRegion[]): WorldMap {
  const regions = new Map<number, WorldMapRegion>()
  const placeByRoomId = new Map<number, RoomPlace>()
  const initiallyVisibleRoomIds = new Set<number>()
  for (const region of source) {
    if (regions.has(region.id)) {
      throw new Error(`${WORLD_MAP_FILE}의 지역 번호가 겹칩니다: ${region.id}`)
    }
    regions.set(region.id, region)
    for (const { id, x, y } of region.rooms) {
      if (placeByRoomId.has(id)) {
        throw new Error(`${WORLD_MAP_FILE}의 방 번호가 겹칩니다: ${id}`)
      }
      placeByRoomId.set(id, { regionId: region.id, x, y })
      if (region.initiallyVisible) initiallyVisibleRoomIds.add(id)
    }
  }
  const worldMap = { regions, placeByRoomId, initiallyVisibleRoomIds }
  assertMarkersResolve(worldMap)
  return worldMap
}

/**
 * 부팅 시 map.json을 읽어 검증하고 색인한다.
 *
 * @param worldRoot data/world 루트 오버라이드(기본: 저장소 data/world) — 테스트 격리용
 * @throws 파일을 읽을 수 없거나, 형식이 틀리거나, 지역 번호나 방 번호가 겹치거나, 출구 표가 가리키는
 *   방이 맞지 않으면 까닭을 담은 에러
 */
export function loadWorldMap(worldRoot?: string): WorldMap {
  return indexRegions(parseRegions(loadWorldFile(WORLD_MAP_FILE, worldRoot)))
}
