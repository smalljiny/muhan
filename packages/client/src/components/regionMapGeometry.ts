// 지역 지도의 순수 계산 — 배치의 칸 번호를 그림의 자리로 바꾸고, 무엇을 잇고 어디를 가운데 둘지 정한다.
// 길이의 단위는 작은 글자(--font-size-small)의 em이다. 글자 크기를 바꾸면 그림도 함께 커지고 여기서 다시 셀 것이 없다.
import type { MapRegionRef, MapRoom } from 'shared/protocol'

import type { RegionMap } from '../transport/mapState'
import { compassOf } from './exitLayout'

export interface MapPoint {
  readonly x: number
  readonly y: number
}

/** 이웃한 두 칸의 가운데 사이. 방 칸(6×4)을 빼면 사방에 3씩 남아 선과 `?`가 들어간다. 칸의 크기는 CSS에 있다. */
export const CELL: MapPoint = { x: 9, y: 7 }

/** 모르는 출구의 선이 옆 칸 쪽으로 나가는 비율. 반보다 짧아, 옆 칸에서 마주 난 `?`와 겹치지 않는다. */
const UNKNOWN_REACH = 0.45

interface RoomMark {
  readonly roomId: number
  readonly name: string
  readonly at: MapPoint
  /** 지금 있는 방인지. */
  readonly here: boolean
}

/**
 * - path: 아는 두 방 사이이고, 출구 이름의 방향대로 그려진다.
 * - loosePath: 아는 두 방 사이이지만 이름에 방위가 없거나 그림의 방향과 다르다.
 * - unknown: 안 가 본 방 쪽의 짧은 선. 끝에 `?`를 둔다.
 * - toRegion, toUnknownRegion: 다른 지역으로 가는 출구 표까지.
 */
type MapLineKind = 'path' | 'loosePath' | 'unknown' | 'toRegion' | 'toUnknownRegion'

export interface MapLine {
  readonly key: string
  readonly kind: MapLineKind
  readonly from: MapPoint
  readonly to: MapPoint
}

/** 다른 지역으로 가는 출구 표. */
export interface RegionMarker {
  readonly key: string
  /** 출구 이름. */
  readonly name: string
  /** 도착하는 지역. 모르면 null이다. */
  readonly to: MapRegionRef | null
  readonly at: MapPoint
  /** 이 출구가 있는 방의 자리. */
  readonly from: MapPoint
}

export interface RegionMapPicture {
  readonly rooms: readonly RoomMark[]
  readonly lines: readonly MapLine[]
  readonly markers: readonly RegionMarker[]
}

const placeOf = ({ x, y }: MapPoint): MapPoint => ({ x: x * CELL.x, y: y * CELL.y })

/** 출구 이름의 방향이 그림에서 두 방이 놓인 방향과 같은지. 몇 칸 늘어난 것은 같은 방향이다. */
function followsCompass(name: string, from: MapPoint, to: MapPoint): boolean {
  const direction = compassOf(name)
  if (direction === undefined) return false
  const [dx, dy] = [to.x - from.x, to.y - from.y]
  const length = Math.max(Math.abs(dx), Math.abs(dy))
  return dx === direction.x * length && dy === direction.y * length
}

/** 아는 두 방 사이의 선. 오가는 출구가 여럿이어도 하나이고, 그 가운데 하나라도 방향이 맞으면 맞는 선이다. */
function pathLines(rooms: readonly MapRoom[]): readonly MapLine[] {
  const byId = new Map(rooms.map((room) => [room.roomId, room]))
  const lines = new Map<string, MapLine>()
  for (const room of rooms) {
    for (const exit of room.exits) {
      const target = exit.kind === 'room' ? byId.get(exit.roomId) : undefined
      if (target === undefined || target === room) continue
      const key = [room.roomId, target.roomId].sort((a, b) => a - b).join('-')
      const line = lines.get(key)
      const kind = followsCompass(exit.name, room, target) ? 'path' : 'loosePath'
      if (line === undefined)
        lines.set(key, { key, kind, from: placeOf(room), to: placeOf(target) })
      else if (kind === 'path') lines.set(key, { ...line, kind })
    }
  }
  return [...lines.values()]
}

/** 방위가 있는 모르는 출구의 짧은 선. 방위가 없는 출구는 어느 쪽인지 알 수 없어 그리지 않는다. */
function unknownLines(rooms: readonly MapRoom[]): readonly MapLine[] {
  return rooms.flatMap((room) =>
    room.exits.flatMap((exit, index): MapLine[] => {
      const direction = exit.kind === 'unknown' ? compassOf(exit.name) : undefined
      if (direction === undefined) return []
      const from = placeOf(room)
      const to = {
        x: from.x + direction.x * CELL.x * UNKNOWN_REACH,
        y: from.y + direction.y * CELL.y * UNKNOWN_REACH,
      }
      return [{ key: `${room.roomId}:${index}`, kind: 'unknown', from, to }]
    }),
  )
}

function regionMarkers(rooms: readonly MapRoom[]): readonly RegionMarker[] {
  return rooms.flatMap((room) =>
    room.exits.flatMap((exit, index): RegionMarker[] => {
      if (exit.kind !== 'region') return []
      const { name, to } = exit
      return [{ key: `${room.roomId}:${index}`, name, to, at: placeOf(exit), from: placeOf(room) }]
    }),
  )
}

/** 받은 지도에서 그릴 것. 모르는 것을 짐작해 더하지 않는다. */
export function regionMapPicture({ region, currentRoomId }: RegionMap): RegionMapPicture {
  const { rooms } = region
  const markers = regionMarkers(rooms)
  return {
    rooms: rooms.map((room) => ({
      roomId: room.roomId,
      name: room.name,
      at: placeOf(room),
      here: room.roomId === currentRoomId,
    })),
    lines: [
      ...pathLines(rooms),
      ...unknownLines(rooms),
      ...markers.map(({ key, to, at, from }): MapLine => ({
        key,
        kind: to === null ? 'toUnknownRegion' : 'toRegion',
        from,
        to: at,
      })),
    ],
    markers,
  }
}

const middle = (values: readonly number[]): number =>
  (Math.min(...values) + Math.max(...values)) / 2

/** 처음 열 때 화면의 가운데 올 자리. 지금 있는 방이고, 이 지도에 없으면 방과 출구 표를 모두 담은 자리의 가운데다. */
export function initialCenter({ rooms, markers }: RegionMapPicture): MapPoint {
  const here = rooms.find((room) => room.here)
  if (here !== undefined) return here.at
  const places = [...rooms, ...markers].map(({ at }) => at)
  if (places.length === 0) return { x: 0, y: 0 }
  return { x: middle(places.map(({ x }) => x)), y: middle(places.map(({ y }) => y)) }
}
