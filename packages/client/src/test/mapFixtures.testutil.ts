// 지역 지도(map:result) 테스트 픽스처. 광장을 가운데 두고 북쪽에 분수대가 있는 작은 지역이다.
import type { MapExit, MapResultEvent, MapRoom } from 'shared/protocol'

import type { RegionMapView } from '../components/useRegionMap'

export const SQUARE = 1001
export const FOUNTAIN = 1002

const roomExit = (name: string, roomId: number): MapExit => ({ kind: 'room', name, roomId })
export const unknownExit = (name: string): MapExit => ({ kind: 'unknown', name })

export function makeMapRoom(overrides: Partial<MapRoom> = {}): MapRoom {
  return {
    roomId: SQUARE,
    name: '광장',
    longDesc: '넓은 광장이다.',
    x: 2,
    y: 3,
    exits: [
      roomExit('북', FOUNTAIN),
      unknownExit('동'),
      { kind: 'region', name: '서', x: 1, y: 3, to: { id: 6, name: '마을 거리' } },
      { kind: 'region', name: '밑', x: 2, y: 4, to: null },
    ],
    ...overrides,
  }
}

export const FOUNTAIN_ROOM = makeMapRoom({
  roomId: FOUNTAIN,
  name: '분수대',
  y: 2,
  exits: [roomExit('남', SQUARE)],
})

/** 지역 지도의 답. 지금 있는 방은 정하지 않으면 광장이다. */
export function mapEvent(
  { rooms = [makeMapRoom(), FOUNTAIN_ROOM], name = '상가 1층' } = {},
  currentRoomId = SQUARE,
): MapResultEvent {
  return {
    type: 'map:result',
    region: { id: 39, name, rooms: [...rooms] },
    knownRegions: [{ id: 39, name }],
    currentRoomId,
  }
}

/** 어둡거나 눈이 멀어 지금 있는 곳을 알 수 없는 답. */
export function unlocatedMapEvent(): MapResultEvent {
  const { currentRoomId: _currentRoomId, ...event } = mapEvent()
  return event
}

/** 지도를 열지 않는 화면에 넘기는 값. */
export const CLOSED_MAP: RegionMapView = {
  map: null,
  frameRef: { current: null },
  open: () => undefined,
  close: () => undefined,
  dismiss: () => undefined,
}
