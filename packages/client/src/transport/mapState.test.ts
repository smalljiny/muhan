import type { ServerEvent } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { mapEvent } from '../test/mapFixtures.testutil'
import {
  MAP_ANSWER_TIMEOUT_MS,
  mapDisconnected,
  mapRequested,
  mapRequestId,
  mapRequestWait,
  nextMapState,
  NO_MAP,
  type MapState,
} from './mapState'

const SENT_AT = 1000
const RATE_LIMITED: ServerEvent = {
  type: 'error',
  code: 'rate_limited',
  message: '잠시 후 다시 시도하세요.',
}
const refusalOf = ({ mapRequest }: MapState): ServerEvent => ({
  type: 'error',
  code: 'rule_rejected',
  message: '그런 지역은 알지 못합니다.',
  correlationId: mapRequestId(mapRequest),
})
const after = (state: MapState, ...events: readonly ServerEvent[]) =>
  events.reduce((current, event) => nextMapState(current, event, 'c1'), state)

const waiting = mapRequested(NO_MAP, SENT_AT)
const phaseOf = ({ mapRequest }: MapState) => mapRequest.phase

describe('mapRequestWait', () => {
  it('청한 적이 없으면 바로 청할 수 있다', () => {
    expect(mapRequestWait(NO_MAP.mapRequest, 0)).toBe(0)
  })

  it('답을 기다리는 동안에는 남은 시간이고, 정한 시간이 지나면 0이다', () => {
    const waitAt = (elapsed: number) => mapRequestWait(waiting.mapRequest, SENT_AT + elapsed)
    expect(waitAt(0)).toBe(MAP_ANSWER_TIMEOUT_MS)
    expect(waitAt(MAP_ANSWER_TIMEOUT_MS - 1)).toBe(1)
    expect(waitAt(MAP_ANSWER_TIMEOUT_MS)).toBe(0)
    expect(waitAt(MAP_ANSWER_TIMEOUT_MS + 1)).toBe(0)
  })

  it.each<[string, MapState]>([
    ['답이 오면', after(waiting, mapEvent())],
    ['거부되면', after(waiting, refusalOf(waiting))],
    ['버려진 명령이 있으면', after(waiting, RATE_LIMITED)],
    ['끊기면', mapDisconnected(waiting)],
  ])('%s 바로 청할 수 있다', (_name, state) => {
    expect(mapRequestWait(state.mapRequest, SENT_AT)).toBe(0)
  })
})

describe('지도 청의 상태', () => {
  it('청마다 상관 키가 다르고, 지도를 비워도 앞의 키를 다시 쓰지 않는다', () => {
    const entered = after(waiting, { type: 'session:entered', characterId: 'c1' })
    const ids = [waiting, mapRequested(waiting, 0), mapRequested(entered, 0)].map(
      ({ mapRequest }) => mapRequestId(mapRequest),
    )
    expect(ids).toEqual(['map:view:1', 'map:view:2', 'map:view:2'])
  })

  it('버려진 명령이 다른 것이었으면 뒤에 온 답을 이 청의 답으로 본다', () => {
    const released = after(waiting, RATE_LIMITED)
    expect(phaseOf(released)).toBe('released')
    expect(phaseOf(after(released, mapEvent()))).toBe('answered')
  })

  it('버려진 명령이 있은 뒤에 온 제 거부도 거부다', () => {
    expect(phaseOf(after(waiting, RATE_LIMITED, refusalOf(waiting)))).toBe('idle')
  })

  it('시간이 지나 다시 청했으면 앞의 청의 늦은 거부로 그만두지 않는다', () => {
    const again = mapRequested(waiting, SENT_AT + MAP_ANSWER_TIMEOUT_MS)
    expect(phaseOf(after(again, refusalOf(waiting)))).toBe('waiting')
    expect(phaseOf(after(again, refusalOf(again)))).toBe('idle')
  })

  it('청하지 않은 동안의 오류와 끊김은 상태를 바꾸지 않는다', () => {
    const answered = after(waiting, mapEvent())
    expect(after(answered, RATE_LIMITED, refusalOf(waiting))).toEqual(answered)
    expect(mapDisconnected(answered)).toBe(answered)
  })
})
