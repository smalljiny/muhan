// WsClient 지역 지도 — 답은 로그에 적지 않고 스냅샷의 map만 바꾸고, 답을 기다리는 동안에는 다시 청하지 않는다.
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ServerEvent } from 'shared'

import {
  FOUNTAIN,
  mapEvent,
  RATE_LIMITED,
  MARKET_REGION,
  STREET_REGION,
  streetMapEvent,
  unlocatedMapEvent,
} from '../test/mapFixtures.testutil.js'
import { makeRoom, roomEvent } from '../test/roomFixtures.testutil.js'
import { connectedHarness, sentFrames } from '../test/wsHarness.testutil.js'
import { isMapOutdated, MAP_ANSWER_TIMEOUT_MS } from './mapState.js'

const entered = (characterId: string): ServerEvent => ({ type: 'session:entered', characterId })
const resumed = (characterId: string): ServerEvent => ({ type: 'session:resumed', characterId })
const refusal = (correlationId?: string): ServerEvent => ({
  type: 'error',
  code: 'rule_rejected',
  message: '그런 지역은 알지 못합니다.',
  ...(correlationId === undefined ? {} : { correlationId }),
})

function openClient() {
  const { client, last } = connectedHarness()
  const receive = (...events: readonly ServerEvent[]) => {
    for (const event of events) last().emit(event)
  }
  receive(entered('c1'))
  last().sent = []
  const requests = () => sentFrames(last()) as { type: string; id: string; regionId?: number }[]
  const snapshot = () => client.getSnapshot()
  const mapState = () => snapshot().mapState
  const phase = () => mapState().request.phase
  return { client, last, receive, requests, snapshot, mapState, phase }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('WsClient 지역 지도의 답', () => {
  it('이벤트 로그는 그대로 두고 map만 바꾼다', () => {
    const { receive, snapshot, mapState } = openClient()
    const before = snapshot()
    expect(before.mapState.map).toBeNull()

    receive(mapEvent())

    const { events, olderChat, commands, mapState: received } = snapshot()
    expect(events).toBe(before.events)
    expect(events).toHaveLength(before.events.length)
    expect(olderChat).toBe(before.olderChat)
    expect(commands).toBe(before.commands)
    const { type: _type, ...expected } = mapEvent()
    expect(received.map).toEqual(expected)

    receive(mapEvent({}, FOUNTAIN))
    expect(mapState().map?.currentRoomId).toBe(FOUNTAIN)
  })

  it('앞의 일시 오류를 지운다', () => {
    const { receive, snapshot } = openClient()
    receive(refusal())
    expect(snapshot().session.lastError).not.toBeNull()

    receive(mapEvent())

    expect(snapshot().session.lastError).toBeNull()
  })

  it('앞의 청의 늦은 답은 버리고, 오류를 지우지도 화면에 알리지도 않는다', () => {
    const { client, receive, snapshot } = openClient()
    client.viewMap(MARKET_REGION.id)
    receive(RATE_LIMITED)
    client.viewMap(STREET_REGION.id)
    const before = snapshot()
    expect(before.session.lastError).not.toBeNull()

    receive(mapEvent())
    expect(snapshot()).toBe(before)

    receive(streetMapEvent())
    expect(snapshot().session.lastError).toBeNull()
  })

  it('끊겨도 같은 캐릭터로 이어지면 남고, 다른 캐릭터로 이어지면 null이다', () => {
    const { client, receive, mapState } = openClient()
    receive(mapEvent())
    const { map } = mapState()

    client.reconnect()
    receive(resumed('c1'))
    expect(mapState().map).toBe(map)

    client.reconnect()
    receive(resumed('c2'))
    expect(mapState().map).toBeNull()
  })

  it('새로 들어가면 null이다', () => {
    const { receive, mapState } = openClient()
    receive(mapEvent())
    expect(mapState().map).not.toBeNull()

    receive(entered('c1'))

    expect(mapState().map).toBeNull()
  })
})

describe('WsClient 지역 지도 청하기', () => {
  it('답을 기다리는 동안에는 다시 보내지 않고, 답이 오면 보낸다', () => {
    const { client, receive, requests, phase } = openClient()
    expect(phase()).toBe('idle')

    expect(client.viewMap()).toBe(true)
    expect(phase()).toBe('waiting')
    expect(client.viewMap()).toBe(false)
    expect(requests()).toEqual([{ type: 'map:view', id: expect.any(String) as string }])

    receive(mapEvent())
    expect(phase()).toBe('answered')
    expect(client.viewMap()).toBe(true)
    expect(new Set(requests().map(({ id }) => id)).size).toBe(2)
  })

  it('제 거부가 오면 그만 기다리고 map은 그대로다', () => {
    const { client, receive, requests, snapshot, phase, mapState } = openClient()
    receive(mapEvent())
    const { map } = mapState()
    client.viewMap()

    receive(refusal(requests()[0]?.id))

    expect(phase()).toBe('idle')
    expect(mapState().map).toBe(map)
    expect(snapshot().session.lastError?.message).toBe('그런 지역은 알지 못합니다.')
  })

  it('다른 명령의 거부로는 그만 기다리지 않는다', () => {
    const { client, receive, phase } = openClient()
    client.viewMap()

    receive(refusal(), refusal('다른 명령'))

    expect(phase()).toBe('waiting')
  })

  it('너무 빨리 보내 버려졌다는 오류에는 상관 키가 없어, 답을 기다리되 다시 보낼 수 있다', () => {
    const { client, receive, phase } = openClient()
    client.viewMap()

    receive(RATE_LIMITED)

    expect(phase()).toBe('released')
    expect(client.viewMap()).toBe(true)
  })

  it('말없이 버려져 답이 오지 않으면 정한 시간 뒤에 다시 보낼 수 있다', () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(1000)
    const { client, requests } = openClient()
    client.viewMap()

    now.mockReturnValue(1000 + MAP_ANSWER_TIMEOUT_MS - 1)
    expect(client.viewMap()).toBe(false)
    now.mockReturnValue(1000 + MAP_ANSWER_TIMEOUT_MS)
    expect(client.viewMap()).toBe(true)

    expect(requests()).toHaveLength(2)
  })

  it('보내지 못하면 기다리지 않는다', () => {
    const { client, last, phase } = openClient()
    last().readyState = 3

    expect(client.viewMap()).toBe(false)
    expect(phase()).toBe('idle')
  })

  it('끊기면 그만 기다린다', () => {
    const { client, last, snapshot, phase } = openClient()
    client.viewMap()

    last().close()

    expect(snapshot().status).toBe('disconnected')
    expect(phase()).toBe('idle')
  })
})

describe('WsClient 지역을 정해 청하기', () => {
  it('정한 지역의 번호를 싣고, 정하지 않으면 싣지 않는다', () => {
    const { client, receive, requests } = openClient()
    client.viewMap(0)
    receive({ ...mapEvent(), region: { id: 0, name: '숲', rooms: [] } })
    client.viewMap()

    expect(requests().map((it) => it.regionId)).toEqual([0, undefined])
    expect(requests()[1]).not.toHaveProperty('regionId')
  })

  it('마지막에 청한 지역이 아닌 늦은 답은 버리고 계속 기다린다', () => {
    const { client, receive, phase, mapState } = openClient()
    receive(mapEvent())
    const { map } = mapState()
    client.viewMap(7)
    receive(RATE_LIMITED)
    client.viewMap(STREET_REGION.id)

    receive({ ...mapEvent(), region: { id: 7, name: '숲', rooms: [] } })
    expect(mapState().map).toBe(map)
    expect(phase()).toBe('waiting')

    receive(streetMapEvent())
    expect(mapState().map?.region.id).toBe(STREET_REGION.id)
    expect(phase()).toBe('answered')
  })

  it('답을 받은 뒤에 온 다른 지역의 답으로도 바뀌지 않는다', () => {
    const { client, receive, mapState } = openClient()
    client.viewMap(MARKET_REGION.id)
    receive(mapEvent(), streetMapEvent())
    expect(mapState().map?.region.id).toBe(MARKET_REGION.id)
  })

  it('지금 있는 지역을 청했으면 지금 있는 방이 든 답만 받는다', () => {
    const { client, receive, phase, mapState } = openClient()
    client.viewMap(STREET_REGION.id)
    receive(RATE_LIMITED)
    client.viewMap()

    receive(streetMapEvent())
    expect(mapState().map).toBeNull()
    expect(phase()).toBe('waiting')

    receive(mapEvent())
    expect(mapState().map?.region.id).toBe(MARKET_REGION.id)
  })

  it('지금 있는 곳을 알 수 없다는 답은 어느 지역이든 받고, 뒤에 온 답이 이긴다', () => {
    const { client, receive, mapState } = openClient()
    client.viewMap()
    const { currentRoomId: _currentRoomId, ...street } = streetMapEvent()
    receive(street)
    expect(mapState().map?.region.id).toBe(STREET_REGION.id)

    receive(unlocatedMapEvent())
    expect(mapState().map?.region.id).toBe(MARKET_REGION.id)
  })
})

describe('WsClient 지도가 옛 자리인지', () => {
  const room = (roomId: number) => roomEvent(makeRoom({ roomId }))

  function openMap() {
    const world = openClient()
    world.receive(room(1))
    world.client.viewMap()
    world.receive(mapEvent())
    const outdated = () => isMapOutdated(world.mapState())
    return { ...world, outdated }
  }

  it('받은 지도가 없으면 옛 것이 아니다', () => {
    const { receive, mapState } = openClient()
    receive(room(1))
    expect(isMapOutdated(mapState())).toBe(false)
  })

  it('다른 방으로 옮겼을 때만 옛 것이고, 새로 청한 답이 오면 아니다', () => {
    const { client, receive, outdated } = openMap()
    expect(outdated()).toBe(false)
    receive(room(1))
    expect(outdated()).toBe(false)

    receive(room(2))
    expect(outdated()).toBe(true)
    client.viewMap()
    expect(outdated()).toBe(true)
    receive(mapEvent())
    expect(outdated()).toBe(false)
  })

  it('청한 뒤에 옮겼으면 답이 와도, 처음 방으로 돌아왔어도 옛 것이다', () => {
    const { client, receive, outdated } = openMap()
    receive(room(2))
    client.viewMap()
    receive(room(3), room(2))

    receive(mapEvent())

    expect(outdated()).toBe(true)
  })

  it('보던 지역이 거부되면 다시 청하지 않게 옛 것이 아니라고 하고, 다른 지역의 거부는 그대로 둔다', () => {
    const { client, receive, requests, outdated } = openMap()
    receive(room(2))
    client.viewMap(STREET_REGION.id)
    receive(refusal(requests().at(-1)?.id))
    expect(outdated()).toBe(true)

    client.viewMap(MARKET_REGION.id)
    receive(refusal(requests().at(-1)?.id))
    expect(outdated()).toBe(false)
  })
})

describe('WsClient 저절로 다시 청하기', () => {
  it('그 지역을 청하되, 답이 와도 앞의 오류를 지우지 않는다', () => {
    const { client, receive, requests, snapshot, phase } = openClient()
    receive(refusal('다른 명령'))

    expect(client.viewMap(MARKET_REGION.id, { automatic: true })).toBe(true)
    receive(mapEvent())

    expect(requests()).toEqual([
      { type: 'map:view', id: expect.any(String) as string, regionId: MARKET_REGION.id },
    ])
    expect(phase()).toBe('answered')
    expect(snapshot().session.lastError?.message).toBe('그런 지역은 알지 못합니다.')

    client.viewMap()
    receive(mapEvent())
    expect(snapshot().session.lastError).toBeNull()
  })
})
