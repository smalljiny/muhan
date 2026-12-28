// WsClient 지역 지도 — 답은 로그에 적지 않고 스냅샷의 map만 바꾸고, 답을 기다리는 동안에는 다시 청하지 않는다.
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ServerEvent } from 'shared'

import { FOUNTAIN, mapEvent } from '../test/mapFixtures.testutil.js'
import { connectedHarness, sentFrames } from '../test/wsHarness.testutil.js'
import { MAP_ANSWER_TIMEOUT_MS } from './mapState.js'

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
  const requests = () => sentFrames(last()) as { type: string; id: string }[]
  const snapshot = () => client.getSnapshot()
  const phase = () => snapshot().mapRequest.phase
  return { client, last, receive, requests, snapshot, phase }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('WsClient 지역 지도의 답', () => {
  it('이벤트 로그는 그대로 두고 map만 바꾼다', () => {
    const { receive, snapshot } = openClient()
    const before = snapshot()
    expect(before.map).toBeNull()

    receive(mapEvent())

    const { events, olderChat, commands, map } = snapshot()
    expect(events).toBe(before.events)
    expect(events).toHaveLength(before.events.length)
    expect(olderChat).toBe(before.olderChat)
    expect(commands).toBe(before.commands)
    const { type: _type, ...expected } = mapEvent()
    expect(map).toEqual(expected)

    receive(mapEvent({}, FOUNTAIN))
    expect(snapshot().map?.currentRoomId).toBe(FOUNTAIN)
  })

  it('앞의 일시 오류를 지운다', () => {
    const { receive, snapshot } = openClient()
    receive(refusal())
    expect(snapshot().session.lastError).not.toBeNull()

    receive(mapEvent())

    expect(snapshot().session.lastError).toBeNull()
  })

  it('끊겨도 같은 캐릭터로 이어지면 남고, 다른 캐릭터로 이어지면 null이다', () => {
    const { client, receive, snapshot } = openClient()
    receive(mapEvent())
    const { map } = snapshot()

    client.reconnect()
    receive(resumed('c1'))
    expect(snapshot().map).toBe(map)

    client.reconnect()
    receive(resumed('c2'))
    expect(snapshot().map).toBeNull()
  })

  it('새로 들어가면 null이다', () => {
    const { receive, snapshot } = openClient()
    receive(mapEvent())
    expect(snapshot().map).not.toBeNull()

    receive(entered('c1'))

    expect(snapshot().map).toBeNull()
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
    const { client, receive, requests, snapshot, phase } = openClient()
    receive(mapEvent())
    const { map } = snapshot()
    client.viewMap()

    receive(refusal(requests()[0]?.id))

    expect(phase()).toBe('idle')
    expect(snapshot().map).toBe(map)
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

    receive({ type: 'error', code: 'rate_limited', message: '잠시 후 다시 시도하세요.' })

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
