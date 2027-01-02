// 지역 지도(map:result) 테스트 픽스처. 광장을 가운데 두고 북쪽에 분수대가 있는 작은 지역이다.
import type { MapExit, MapRegionRef, MapResultEvent, MapRoom } from 'shared/protocol'

import type { RegionMapView } from '../components/useRegionMap'

export const SQUARE = 1001
export const FOUNTAIN = 1002
export const ALLEY = 1101

/** 광장이 있는 지역과, 광장의 `서` 출구로 가는 지역. */
export const MARKET_REGION: MapRegionRef = { id: 39, name: '상가 1층' }
export const STREET_REGION: MapRegionRef = { id: 6, name: '마을 거리' }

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
      { kind: 'region', name: '서', x: 1, y: 3, to: STREET_REGION },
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
  { rooms = [makeMapRoom(), FOUNTAIN_ROOM], name = MARKET_REGION.name } = {},
  currentRoomId = SQUARE,
): MapResultEvent {
  return {
    type: 'map:result',
    region: { id: MARKET_REGION.id, name, rooms: [...rooms] },
    knownRegions: [STREET_REGION, { id: MARKET_REGION.id, name }],
    currentRoomId,
  }
}

/** 다른 지역의 답. 지금 있는 방은 정하지 않으면 광장이라 이 지역에 없다. */
export function streetMapEvent(currentRoomId = SQUARE): MapResultEvent {
  const alley = makeMapRoom({ roomId: ALLEY, name: '골목길', x: 0, y: 0, exits: [] })
  const corner = { ...alley, roomId: ALLEY + 1, name: '막다른 길', x: 16, y: 10 }
  return {
    ...mapEvent({}, currentRoomId),
    region: { ...STREET_REGION, rooms: [alley, corner] },
  }
}

/** 어둡거나 눈이 멀어 지금 있는 곳을 알 수 없는 답. */
export function unlocatedMapEvent(): MapResultEvent {
  const { currentRoomId: _currentRoomId, ...event } = mapEvent()
  return event
}

/** 보낸 것이 너무 많아 서버가 읽지 않고 버렸다는 오류. 무엇을 버렸는지는 알 수 없다. */
export const RATE_LIMITED = {
  type: 'error',
  code: 'rate_limited',
  message: '잠시 후 다시 시도하세요.',
} as const

/** 지도를 열지 않는 화면에 넘기는 값. */
export const CLOSED_MAP: RegionMapView = {
  shown: null,
  fullScreen: false,
  frameRef: { current: null },
  buttonRef: { current: null },
  open: () => undefined,
  viewRegion: () => undefined,
  pickRegion: () => undefined,
  toggleList: () => undefined,
  close: () => undefined,
}

/** 누른 것을 보지 않는 테스트에서 `지도` 버튼에 거는 값. */
export const IDLE_MAP_BUTTON = {
  ref: undefined,
  onOpen: () => undefined,
  onFocus: () => undefined,
  onBlur: () => undefined,
}
