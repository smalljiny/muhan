// 지역 지도와 그것을 청한 일의 상태 전이 — 순수 함수 모듈. 전송 계층 클래스를 import하지 않는다(knownSpellsState.ts 관례).
// 답은 크고(수십 KB) 읽을 글이 아니라, 로그에 적지 않고 이 상태만 바꾼다.

import type { ServerEvent, ServerEventPayload } from 'shared/protocol'

/** 마지막으로 받은 지역 지도 — map:result 페이로드를 그대로 쓰는 계약 파생 타입이다. */
export type RegionMap = Readonly<ServerEventPayload<'map:result'>>

/** 마지막으로 지도를 청한 일. */
export interface MapRequest {
  /** 몇 번째 청인지. 청한 적이 없으면 0이다. 지도를 비워도 이어 센다. */
  readonly seq: number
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
  readonly mapRequest: MapRequest
}

export const NO_MAP: MapState = { map: null, mapRequest: { seq: 0, sentAt: 0, phase: 'idle' } }

/** 이만큼 기다려도 답이 없으면 잃은 것으로 보고 다시 청하게 둔다. 서버는 속도 상한을 넘긴 명령을 말없이 버리기도 한다. */
export const MAP_ANSWER_TIMEOUT_MS = 10_000

/** 지도를 청하는 명령에 싣는 상관 키. 거부에만 되돌아온다. */
export const mapRequestId = ({ seq }: MapRequest): string => `map:view:${seq}`

/**
 * 다음 지도를 청하기까지 기다릴 시간(ms). 0이면 지금 청해도 된다. 답에는 상관 키가 없어 어느 청의 답인지 알 수 없으므로,
 * 답을 기다리는 동안에는 새로 청하지 않는다.
 */
export function mapRequestWait({ sentAt, phase }: MapRequest, now: number): number {
  return phase === 'waiting' ? Math.max(0, sentAt + MAP_ANSWER_TIMEOUT_MS - now) : 0
}

/** 지도를 새로 청한 뒤의 상태. */
export function mapRequested({ map, mapRequest }: MapState, now: number): MapState {
  return { map, mapRequest: { seq: mapRequest.seq + 1, sentAt: now, phase: 'waiting' } }
}

const isPending = ({ phase }: MapRequest) => phase === 'waiting' || phase === 'released'

/** 청한 것의 답이 오지 않게 됐다. 기다리던 것이 없으면 그대로다. */
const dropped = (request: MapRequest): MapRequest =>
  isPending(request) ? { ...request, phase: 'idle' } : request

/** 끊긴 뒤의 상태. 바뀔 것이 없으면 받은 것을 그대로 돌려준다. */
export function mapDisconnected(state: MapState): MapState {
  const mapRequest = dropped(state.mapRequest)
  return mapRequest === state.mapRequest ? state : { map: state.map, mapRequest }
}

/** 오류를 받은 뒤의 청. 속도 상한을 넘겨 버린 명령은 서버가 읽지 않아 상관 키가 없다. */
function afterError(
  request: MapRequest,
  { code, correlationId }: ServerEventPayload<'error'>,
): MapRequest {
  if (correlationId === mapRequestId(request)) return dropped(request)
  if (code === 'rate_limited' && request.phase === 'waiting')
    return { ...request, phase: 'released' }
  return request
}

/** 이벤트를 받은 뒤의 지도 상태. characterId는 이벤트를 받기 직전의 캐릭터다. */
export function nextMapState(
  { map, mapRequest }: MapState,
  event: ServerEvent,
  characterId: string | null,
): MapState {
  switch (event.type) {
    case 'map:result': {
      const { type: _type, ...received } = event
      return { map: received, mapRequest: { ...mapRequest, phase: 'answered' } }
    }
    case 'session:entered':
      return { map: null, mapRequest: dropped(mapRequest) }
    case 'session:resumed':
      return {
        map: event.characterId === characterId ? map : null,
        mapRequest: dropped(mapRequest),
      }
    case 'error':
      return { map, mapRequest: afterError(mapRequest, event) }
    default:
      return { map, mapRequest }
  }
}
