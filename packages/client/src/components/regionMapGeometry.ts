// 지역 지도의 순수 계산 — 배치의 칸 번호를 그림의 자리로 바꾸고, 무엇을 잇고 어디를 얼마나 크게 볼지 정한다.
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
  /** 이 선으로 나가거나 들어오는 방. */
  readonly roomIds: readonly number[]
}

/** 다른 지역으로 가는 출구 표. */
export interface RegionMarker {
  readonly key: string
  /** 출구 이름. */
  readonly name: string
  /** 도착하는 지역. 모르면 null이다. */
  readonly to: MapRegionRef | null
  readonly at: MapPoint
  /** 이 출구가 있는 방과 그 자리. */
  readonly roomId: number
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
      const roomIds = [room.roomId, target.roomId].sort((a, b) => a - b)
      const key = roomIds.join('-')
      const line = lines.get(key)
      const kind = followsCompass(exit.name, room, target) ? 'path' : 'loosePath'
      if (line === undefined)
        lines.set(key, { key, kind, from: placeOf(room), to: placeOf(target), roomIds })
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
      const { roomId } = room
      return [{ key: `${roomId}:${index}`, kind: 'unknown', from, to, roomIds: [roomId] }]
    }),
  )
}

function regionMarkers(rooms: readonly MapRoom[]): readonly RegionMarker[] {
  return rooms.flatMap((room) =>
    room.exits.flatMap((exit, index): RegionMarker[] => {
      if (exit.kind !== 'region') return []
      const { name, to } = exit
      const { roomId } = room
      const key = `${roomId}:${index}`
      return [{ key, name, to, at: placeOf(exit), roomId, from: placeOf(room) }]
    }),
  )
}

/** 받은 지도에서 그릴 것. 모르는 것을 짐작해 더하지 않는다. */
export function regionMapPicture({
  region: { rooms },
  currentRoomId,
}: Pick<RegionMap, 'region' | 'currentRoomId'>): RegionMapPicture {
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
      ...markers.map(({ key, to, at, roomId, from }): MapLine => ({
        key,
        kind: to === null ? 'toUnknownRegion' : 'toRegion',
        from,
        to: at,
        roomIds: [roomId],
      })),
    ],
    markers,
  }
}

/** 지도의 보이는 자리. center는 화면의 가운데 오는 지도의 자리고, scale은 배율이다. */
export interface Viewport {
  readonly center: MapPoint
  readonly scale: number
}

/** 화면의 크기. 단위는 배율을 곱하기 전의 em이다. */
export interface ScreenSize {
  readonly width: number
  readonly height: number
}

/** 배율의 아래. 가장 긴 지역(가로 9칸, 세로 33칸)도 390×844의 `더 크게`에서 다 들어온다. */
export const MIN_SCALE = 0.08
export const MAX_SCALE = 2
/** 이보다 작게 보면 이름을 읽을 수 없어 감춘다. */
export const NAMES_MIN_SCALE = 0.7

/** 방과 출구 표의 칸. 크기는 CSS의 .tile과 같다. */
const TILE: ScreenSize = { width: 6, height: 4 }

const clampScale = (scale: number): number => Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale))

/** 칸이 놓이는 자리. 방과 출구 표다. */
export const placesOf = ({ rooms, markers }: RegionMapPicture): readonly MapPoint[] =>
  [...rooms, ...markers].map(({ at }) => at)

/** 방과 출구 표를 모두 담는 자리. 화면의 크기를 아직 모르면(0) 배율을 바꾸지 않는다. */
function wholeViewport(places: readonly MapPoint[], { width, height }: ScreenSize): Viewport {
  if (places.length === 0) return { center: { x: 0, y: 0 }, scale: 1 }
  const [xs, ys] = [places.map(({ x }) => x), places.map(({ y }) => y)]
  const [left, right] = [Math.min(...xs), Math.max(...xs)]
  const [top, bottom] = [Math.min(...ys), Math.max(...ys)]
  // 가장자리의 칸이 화면 끝에 붙지 않게 1em을 더 둔다.
  const fit = Math.min(
    1,
    width / (right - left + TILE.width + 1),
    height / (bottom - top + TILE.height + 1),
  )
  return {
    center: { x: (left + right) / 2, y: (top + bottom) / 2 },
    scale: fit > 0 ? clampScale(fit) : 1,
  }
}

/** 처음 보일 자리. 지금 있는 방이 가운데 오고, 이 지도에 없으면 지역 전체가 보인다. */
export function initialViewport(picture: RegionMapPicture, size: ScreenSize): Viewport {
  const here = picture.rooms.find((room) => room.here)
  return here === undefined ? wholeViewport(placesOf(picture), size) : { center: here.at, scale: 1 }
}

/** 그림을 화면에서 그만큼 옮긴다. 끌기처럼 그림이 움직이는 쪽이 양수다. */
export function panBy({ center, scale }: Viewport, { x, y }: MapPoint): Viewport {
  return { center: { x: center.x - x / scale, y: center.y - y / scale }, scale }
}

/** 배율을 factor배로 바꾼다. 화면의 point(가운데가 원점이다)에 보이던 자리는 제자리에 있다. */
export function zoomAt({ center, scale }: Viewport, factor: number, point: MapPoint): Viewport {
  const next = clampScale(scale * factor)
  const shift = 1 / scale - 1 / next
  return { center: { x: center.x + point.x * shift, y: center.y + point.y * shift }, scale: next }
}

type Fingers = readonly [MapPoint, MapPoint]

const between = ([a, b]: Fingers): MapPoint => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
/** 손가락이 한 점에 모여도 나눌 수 있게 0보다 크다. */
const spread = ([a, b]: Fingers): number => Math.max(0.01, Math.hypot(a.x - b.x, a.y - b.y))

/** 두 손가락이 from에서 to로 움직인 만큼 옮기고 키운다. */
export function pinch(viewport: Viewport, from: Fingers, to: Fingers): Viewport {
  const [start, end] = [between(from), between(to)]
  const moved = panBy(viewport, { x: end.x - start.x, y: end.y - start.y })
  return zoomAt(moved, spread(to) / spread(from), end)
}

/** 화면의 크기가 바뀐 뒤에도, 보이던 것이 화면의 왼쪽 위에서 같은 거리에 있게 한다. */
export function holdTopLeft(viewport: Viewport, before: ScreenSize, after: ScreenSize): Viewport {
  return panBy(viewport, {
    x: (before.width - after.width) / 2,
    y: (before.height - after.height) / 2,
  })
}

/** 가운데에서 distance만큼 떨어진 것이 half 안에 들기까지 모자란 거리. */
const overshoot = (distance: number, half: number): number =>
  Math.sign(distance) * Math.max(0, Math.abs(distance) - half)

/** places 가운데 적어도 한 칸은 다 보이게, 다 나갔으면 가장 적게 되돌린다. */
export function keepInSight(
  viewport: Viewport,
  places: readonly MapPoint[],
  { width, height }: ScreenSize,
): Viewport {
  const { center, scale } = viewport
  const halfWidth = Math.max(0, (width / scale - TILE.width) / 2)
  const halfHeight = Math.max(0, (height / scale - TILE.height) / 2)
  const gaps = places.map(({ x, y }) => ({
    x: overshoot(x - center.x, halfWidth),
    y: overshoot(y - center.y, halfHeight),
  }))
  const [first, ...rest] = gaps
  if (first === undefined) return viewport
  const size = ({ x, y }: MapPoint) => Math.hypot(x, y)
  const gap = rest.reduce((least, it) => (size(it) < size(least) ? it : least), first)
  if (size(gap) === 0) return viewport
  return { center: { x: center.x + gap.x, y: center.y + gap.y }, scale }
}

/** 바퀴의 단위(WheelEvent.deltaMode)마다의 px. 차례로 px, 줄, 쪽이다. */
const WHEEL_UNITS = [1, 16, 400]
const WHEEL_SPEED = 0.002
/** 트랙패드에서 두 손가락을 벌리면 브라우저가 ctrlKey를 붙인 작은 바퀴로 알린다. */
const TRACKPAD_PINCH_SPEED = 0.01

/** 바퀴를 굴린 만큼의 배율. 한 번에 두 배를 넘지 않는다. */
export function wheelFactor({
  deltaY,
  deltaMode,
  ctrlKey,
}: Pick<WheelEvent, 'deltaY' | 'deltaMode' | 'ctrlKey'>): number {
  const distance = deltaY * (WHEEL_UNITS[deltaMode] ?? 1)
  const factor = Math.exp(-distance * (ctrlKey ? TRACKPAD_PINCH_SPEED : WHEEL_SPEED))
  return Math.min(2, Math.max(0.5, factor))
}
