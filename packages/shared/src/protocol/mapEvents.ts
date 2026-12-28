import { z } from 'zod'
import { correlationIdFieldSchema } from './payloads.js'

/**
 * 지역 지도의 명령과 답(region-map-exploration 스펙 §3.3·§3.4, v91).
 *
 * `map:result`는 요청한 사람에게만 가고 아는 곳만 싣는다. 모르는 방의 번호·이름·자리는 물론, 모르는 방이나
 * 지역이 몇 곳인지도 싣지 않는다. 가리는 일은 서버가 하고, 스키마는 모르는 출구에 도착지가 붙은 이벤트를 거부한다.
 *
 * 상태 이벤트라 correlationId를 싣지 않는다. 거부만 error가 명령의 `id`를 반향한다. 모르는 지역과 없는 지역은
 * 같은 거부다.
 */

/** 개수와 길이의 상한. 실제 월드보다 넉넉하며, 그 안에 드는지는 테스트가 본다. */
const REGION_ROOMS_MAX = 500
const KNOWN_REGIONS_MAX = 1000
const ROOM_EXITS_MAX = 64
const PLACE_NAME_MAX = 100
const EXIT_NAME_MAX = 32
const LONG_DESC_MAX = 2000

const roomIdSchema = z.int().min(0)
const regionIdSchema = z.int().min(0)

/**
 * 지역 지도를 청한다. `regionId`가 없으면 지금 있는 지역이고, 지금 있는 곳을 볼 수 없으면 `상가 1층`이다.
 * 번호에 상한을 두지 않는다. 상한이 있으면 거부가 달라져 지역의 수를 알 수 있다.
 */
export const mapViewCommandSchema = z.strictObject({
  type: z.literal('map:view'),
  regionId: regionIdSchema.optional(),
  id: correlationIdFieldSchema,
})

/** 아는 지역의 번호와 이름. */
const mapRegionRefSchema = z.strictObject({
  id: regionIdSchema,
  name: z.string().min(1).max(PLACE_NAME_MAX),
})

const exitNameSchema = z.string().min(1).max(EXIT_NAME_MAX)

/**
 * 아는 방의 출구.
 * - `room`: 같은 지역의 아는 방으로 간다. 그 방은 같은 답의 `region.rooms`에 있다.
 * - `unknown`: 가는 곳을 모른다. 출구 이름만 있다.
 * - `region`: 다른 지역으로 간다. (x, y)는 출구 표의 자리고, `to`는 도착 지역이다. 도착 방을 모르면 `null`이다.
 */
const mapExitSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('room'), name: exitNameSchema, roomId: roomIdSchema }),
  z.strictObject({ kind: z.literal('unknown'), name: exitNameSchema }),
  z.strictObject({
    kind: z.literal('region'),
    name: exitNameSchema,
    x: z.int(),
    y: z.int(),
    to: mapRegionRefSchema.nullable(),
  }),
])

/** 아는 방 하나. 이름과 설명은 빌 수 있다. `exits`는 지금 보이는 출구이고 방의 출구 차례다. */
const mapRoomSchema = z.strictObject({
  roomId: roomIdSchema,
  name: z.string().max(PLACE_NAME_MAX),
  longDesc: z.string().max(LONG_DESC_MAX),
  x: z.int(),
  y: z.int(),
  exits: z.array(mapExitSchema).max(ROOM_EXITS_MAX),
})

export const mapResultEventSchema = z.strictObject({
  type: z.literal('map:result'),
  region: z.strictObject({
    ...mapRegionRefSchema.shape,
    rooms: z.array(mapRoomSchema).max(REGION_ROOMS_MAX),
  }),
  /** 고를 수 있는 지역. `region`도 들어 있다. */
  knownRegions: z.array(mapRegionRefSchema).max(KNOWN_REGIONS_MAX),
  /** 지금 있는 방. 어둡거나 눈이 멀어 알 수 없으면 키가 없다. `region`에 없는 방일 수 있다. */
  currentRoomId: roomIdSchema.optional(),
})

export type MapViewCommand = z.infer<typeof mapViewCommandSchema>
export type MapResultEvent = z.infer<typeof mapResultEventSchema>
export type MapRegionRef = z.infer<typeof mapRegionRefSchema>
export type MapRoom = z.infer<typeof mapRoomSchema>
export type MapExit = z.infer<typeof mapExitSchema>
