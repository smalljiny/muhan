// 지역 지도와 그것을 청한 일의 상태 전이 — 순수 함수 모듈. 전송 계층 클래스를 import하지 않는다(knownSpellsState.ts 관례).
// 답은 크고(수십 KB) 읽을 글이 아니라, 로그에 적지 않고 이 상태만 바꾼다.

import type { MapViewCommand, ServerEvent, ServerEventPayload } from 'shared/protocol'

/** 마지막으로 받은 지역 지도 — map:result 페이로드를 그대로 쓰는 계약 파생 타입이다. */
export type RegionMap = Readonly<ServerEventPayload<'map:result'>>

/** 마지막으로 지도를 청한 일. */
export interface MapRequest {
  /** 몇 번째 청인지. 청한 적이 없으면 0이다. 지도를 비워도 이어 센다. */
  readonly seq: number
  /** 청한 지역. 지금 있는 지역을 청했으면 undefined다. */
  readonly regionId: number | undefined
  /** 사람이 청한 것이 아니라, 있는 방이 바뀌어 저절로 다시 청한 것인지. */
  readonly automatic: boolean
  /** 보낸 시각(performance.now). */
  readonly sentAt: number
  /**
   * - idle: 청한 적이 없거나, 거부되거나 끊겨 답이 오지 않는다.
   * - waiting: 답을 기다린다.
   * - released: 속도 상한을 넘겨 버려진 명령이 있다. 청한 지도였을 수 있어 다시 청하게 두지만, 답이 오면 받는다.
   * - answered: 답이 왔다.
   */
  readonly phase: 'idle' | 'waiting' | 'released' | 'answered'
}

export interface MapState {
  /**
   * 마지막으로 받은 지역 지도. 받기 전에는 null이고, map:result가 통째로 바꾼다. 새로 들어가거나 다른 캐릭터로 이어지면
   * null로 비운다(knownSpells 선례). 지금 열려 있는지는 화면(useRegionMap)이 정한다.
   */
  readonly map: RegionMap | null
  readonly request: MapRequest
  /** 지금 있는 지역을 청해 마지막으로 답을 받은 청의 번호. 바뀌면 화면은 지금 있는 방으로 돌아간다. */
  readonly homeSeq: number
  /** map을 청한 뒤 다른 방으로 옮긴 횟수. 0이 아니면 옛 자리를 담은 지도다. 갔다가 돌아온 것도 센다. */
  readonly movesSinceMap: number
  /** 마지막으로 청한 뒤 다른 방으로 옮긴 횟수. 답이 오면 movesSinceMap이 된다. */
  readonly movesSinceRequest: number
}

export const NO_MAP: MapState = {
  map: null,
  request: { seq: 0, regionId: undefined, automatic: false, sentAt: 0, phase: 'idle' },
  homeSeq: 0,
  movesSinceMap: 0,
  movesSinceRequest: 0,
}

/** 이만큼 기다려도 답이 없으면 잃은 것으로 보고 다시 청하게 둔다. 서버는 속도 상한을 넘긴 명령을 말없이 버리기도 한다. */
export const MAP_ANSWER_TIMEOUT_MS = 10_000

/** 지도를 청하는 명령에 싣는 상관 키. 거부에만 되돌아온다. */
const mapRequestId = ({ seq }: MapRequest): string => `map:view:${seq}`

/** 그 청을 보낼 명령. */
export function mapViewCommand(request: MapRequest): MapViewCommand {
  const { regionId } = request
  return {
    type: 'map:view',
    ...(regionId === undefined ? {} : { regionId }),
    id: mapRequestId(request),
  }
}

const timeLeft = ({ sentAt }: MapRequest, now: number): number =>
  Math.max(0, sentAt + MAP_ANSWER_TIMEOUT_MS - now)

const isPending = ({ phase }: MapRequest) => phase === 'waiting' || phase === 'released'

/**
 * 다음 지도를 청하기까지 기다릴 시간(ms). 0이면 지금 청해도 된다. 답이 크고 상관 키가 없어, 답을 기다리는 동안에는
 * 새로 청하지 않는다.
 */
export function mapRequestWait(request: MapRequest, now: number): number {
  return request.phase === 'waiting' ? timeLeft(request, now) : 0
}

/** 저절로 다시 청하기까지 기다릴 시간(ms). 속도 상한을 넘긴 뒤에는 사람과 달리 곧바로 다시 보내지 않는다. */
export function mapRefreshWait(request: MapRequest, now: number): number {
  return isPending(request) ? timeLeft(request, now) : 0
}

/** 받은 지도를 청한 뒤에 방을 옮겨, 지금 있는 자리가 다를 수 있는지. */
export const isMapOutdated = ({ map, movesSinceMap }: MapState): boolean =>
  map !== null && movesSinceMap > 0

/** 지도를 새로 청한 뒤의 상태. */
export function mapRequested(
  state: MapState,
  { regionId, automatic }: Pick<MapRequest, 'regionId' | 'automatic'>,
  now: number,
): MapState {
  const seq = state.request.seq + 1
  return {
    ...state,
    request: { seq, regionId, automatic, sentAt: now, phase: 'waiting' },
    movesSinceRequest: 0,
  }
}

/** 청한 것의 답이 오지 않게 됐다. 기다리던 것이 없으면 그대로다. */
const dropped = (request: MapRequest): MapRequest =>
  isPending(request) ? { ...request, phase: 'idle' } : request

/** 끊긴 뒤의 상태. 바뀔 것이 없으면 받은 것을 그대로 돌려준다. */
export function mapDisconnected(state: MapState): MapState {
  const request = dropped(state.request)
  return request === state.request ? state : { ...state, request }
}

/**
 * 마지막으로 청한 지도의 답인지. 답에는 상관 키가 없어, 늦게 온 앞의 청의 답은 지역으로 가린다. 지금 있는 지역을 청했으면
 * 지금 있는 방이 든 지역이어야 한다. 지금 있는 곳을 알 수 없다는 답은 가릴 것이 없어 받는다. 답은 보낸 차례로 오므로,
 * 앞의 청의 답이었으면 곧 마지막 청의 답이 바꾼다.
 */
function answers({ regionId }: MapRequest, { region, currentRoomId }: RegionMap): boolean {
  if (regionId !== undefined) return region.id === regionId
  return currentRoomId === undefined || region.rooms.some(({ roomId }) => roomId === currentRoomId)
}

function afterAnswer(state: MapState, map: RegionMap): MapState {
  const { request, homeSeq, movesSinceRequest } = state
  if (!answers(request, map)) return state
  return {
    ...state,
    map,
    request: { ...request, phase: 'answered' },
    homeSeq: request.regionId === undefined ? request.seq : homeSeq,
    movesSinceMap: movesSinceRequest,
  }
}

function afterError(
  state: MapState,
  { code, correlationId }: ServerEventPayload<'error'>,
): MapState {
  const { map, request, movesSinceMap, movesSinceRequest } = state
  if (correlationId === mapRequestId(request)) {
    // 보던 지역이 거부되면 다시 청해도 같으므로, 새로 받은 것으로 쳐서 그만둔다.
    const isShown = request.regionId !== undefined && request.regionId === map?.region.id
    return {
      ...state,
      request: dropped(request),
      movesSinceMap: isShown ? movesSinceRequest : movesSinceMap,
    }
  }
  // 속도 상한을 넘겨 버린 명령은 서버가 읽지 않아 상관 키가 없다.
  if (code === 'rate_limited' && request.phase === 'waiting')
    return { ...state, request: { ...request, phase: 'released' } }
  return state
}

/** 이벤트를 받기 직전의 캐릭터와 방. */
interface Before {
  readonly characterId: string | null
  readonly roomId: number | null
}

/** 이벤트를 받은 뒤의 상태. 바뀔 것이 없으면 받은 것을 그대로 돌려준다. */
export function nextMapState(state: MapState, event: ServerEvent, before: Before): MapState {
  const { map, request, movesSinceMap, movesSinceRequest } = state
  switch (event.type) {
    case 'map:result': {
      const { type: _type, ...received } = event
      return afterAnswer(state, received)
    }
    case 'world:room':
      if (event.roomId === before.roomId) return state
      return {
        ...state,
        movesSinceMap: movesSinceMap + 1,
        movesSinceRequest: movesSinceRequest + 1,
      }
    case 'session:entered':
      return { ...state, map: null, request: dropped(request) }
    case 'session:resumed':
      return {
        ...state,
        map: event.characterId === before.characterId ? map : null,
        request: dropped(request),
      }
    case 'error':
      return afterError(state, event)
    default:
      return state
  }
}
