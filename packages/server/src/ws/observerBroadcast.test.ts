import { describe, it, expect, vi } from 'vitest'
import type { ServerEvent } from 'shared'
import { HIDDEN_FLAGS, makeCreature, makeRoom } from '../world/roomFixtures.testutil.js'
import { broadcastToObservers, type ObserverBroadcastDeps } from './observerBroadcast.js'

/**
 * 관찰자 전송 공용 함수 — 2a 관찰자 통지(이름 해석·생략)·2b 사망 방 뷰·하위 단계별 격리를 검증한다.
 * attack·cast 핸들러가 함께 쓴다.
 */

const OBSERVED: ServerEvent = { type: 'system:reload', reason: '관찰자 테스트' }

type SentEvent = Parameters<ObserverBroadcastDeps['sendToRoom']>[1]

/** 송신기에 넘긴 이벤트(또는 수신자별 빌더)를 `recipientId` 기준으로 푼다. */
function eventFor(event: SentEvent | undefined, recipientId = 'other'): ServerEvent | undefined {
  return typeof event === 'function' ? event(recipientId) : event
}

function harness(
  options: { name?: string; throwOn?: ServerEvent['type']; hidden?: readonly string[] } = {},
) {
  const room = makeRoom({ roomId: 3, occupants: new Set(['actor', 'other']) })
  const sendToRoom = vi.fn<ObserverBroadcastDeps['sendToRoom']>((_room, event) => {
    if (eventFor(event)?.type === options.throwOn) throw new Error('boom')
  })
  const logger = { error: vi.fn() }
  const hidden = new Set(options.hidden ?? [])
  const deps: ObserverBroadcastDeps = {
    sendToRoom,
    resolveCharacterName: (id) => (id === 'actor' ? options.name : `이름:${id}`),
    resolveActorFlags: (id) => (hidden.has(id) ? HIDDEN_FLAGS : ''),
    logger,
  }
  return { room, sendToRoom, logger, deps }
}

/** 송신기 호출을 `[이벤트 type, exclude]`로 — 빌더는 'other' 수신자 기준으로 푼다. */
function sentTypes(h: ReturnType<typeof harness>): Array<string | undefined> {
  return h.sendToRoom.mock.calls.map(([, event]) => eventFor(event)?.type)
}

describe('broadcastToObservers', () => {
  it('해석된 행위자 이름으로 관찰자 이벤트를 지어 행위자를 뺀 방에 보낸다', () => {
    const h = harness({ name: '행위자' })
    const build = vi.fn((_name: string): ServerEvent | undefined => OBSERVED)

    broadcastToObservers(h.deps, h.room, 'actor', { observed: build, killed: false, logFields: {} })

    expect(build).toHaveBeenCalledWith('행위자')
    expect(h.sendToRoom).toHaveBeenCalledTimes(1)
    expect(h.sendToRoom).toHaveBeenCalledWith(h.room, OBSERVED, new Set(['actor']))
  })

  it('alsoExclude를 주면 행위자와 합친 집합을 제외한다', () => {
    const h = harness({ name: '행위자' })

    broadcastToObservers(h.deps, h.room, 'actor', {
      observed: () => OBSERVED,
      killed: false,
      logFields: {},
      alsoExclude: ['target'],
    })

    expect(h.sendToRoom).toHaveBeenCalledTimes(1)
    expect(h.sendToRoom).toHaveBeenCalledWith(h.room, OBSERVED, new Set(['actor', 'target']))
  })

  it('killed이고 alsoExclude를 주면 2a·2b 모두 같은 합집합을 제외한다', () => {
    const h = harness({ name: '행위자' })

    broadcastToObservers(h.deps, h.room, 'actor', {
      observed: () => OBSERVED,
      killed: true,
      logFields: {},
      alsoExclude: ['target'],
    })

    expect(
      h.sendToRoom.mock.calls.map(([, event, exclude]) => [eventFor(event)?.type, exclude]),
    ).toEqual([
      ['system:reload', new Set(['actor', 'target'])],
      ['world:room', new Set(['actor', 'target'])],
    ])
  })

  it.each([undefined, ''])('행위자 이름이 %j이면 관찰자 이벤트를 짓지 않는다', (name) => {
    const h = harness(name === undefined ? {} : { name })
    const build = vi.fn((): ServerEvent | undefined => OBSERVED)

    broadcastToObservers(h.deps, h.room, 'actor', { observed: build, killed: false, logFields: {} })

    expect(build).not.toHaveBeenCalled()
    expect(h.sendToRoom).not.toHaveBeenCalled()
  })

  it('빌더가 undefined를 돌려주면 2a를 생략한다', () => {
    const h = harness({ name: '행위자' })

    broadcastToObservers(h.deps, h.room, 'actor', {
      observed: () => undefined,
      killed: false,
      logFields: {},
    })

    expect(h.sendToRoom).not.toHaveBeenCalled()
  })

  it('killed면 2a 뒤에 현재 방 뷰 world:room을 보낸다', () => {
    const h = harness({ name: '행위자' })
    h.room.creatures.push(makeCreature('3:c0', '고블린'))

    broadcastToObservers(h.deps, h.room, 'actor', {
      observed: () => OBSERVED,
      killed: true,
      logFields: {},
    })

    expect(sentTypes(h)).toEqual(['system:reload', 'world:room'])
  })

  it('2b 방 뷰는 수신자별로 투영해 숨은 점유자를 다른 관찰자에게서 빼고 본인에게는 남긴다', () => {
    const h = harness({ name: '행위자', hidden: ['hider'] })
    h.room.occupants.add('hider')

    broadcastToObservers(h.deps, h.room, 'actor', {
      observed: () => OBSERVED,
      killed: true,
      logFields: {},
    })

    const roomCall = h.sendToRoom.mock.calls[1]
    const build = roomCall?.[1]
    expect(typeof build).toBe('function')
    expect(roomCall?.[2]).toEqual(new Set(['actor']))
    const otherView = eventFor(build, 'other')
    const hiderView = eventFor(build, 'hider')
    if (otherView?.type !== 'world:room' || hiderView?.type !== 'world:room') {
      throw new Error('world:room이 아니다')
    }
    expect(otherView.occupants.map((o) => o.characterId)).toEqual(['actor', 'other'])
    expect(hiderView.occupants.map((o) => o.characterId)).toEqual(['actor', 'other', 'hider'])
  })

  it('2a가 던져도 2b를 보내고 로그 필드에 step·roomId를 붙여 1회 기록한다', () => {
    const h = harness({ name: '행위자', throwOn: 'system:reload' })

    broadcastToObservers(h.deps, h.room, 'actor', {
      observed: () => OBSERVED,
      killed: true,
      logFields: { actorId: 'actor' },
    })

    expect(sentTypes(h)).toEqual(['system:reload', 'world:room'])
    expect(h.logger.error).toHaveBeenCalledTimes(1)
    expect(h.logger.error.mock.calls[0]?.[0]).toMatchObject({
      actorId: 'actor',
      roomId: 3,
      step: 'observed',
    })
  })

  it('2b가 던져도 함수는 던지지 않는다', () => {
    const h = harness({ name: '행위자', throwOn: 'world:room' })

    expect(() =>
      broadcastToObservers(h.deps, h.room, 'actor', {
        observed: () => OBSERVED,
        killed: true,
        logFields: {},
      }),
    ).not.toThrow()
    expect(h.logger.error.mock.calls[0]?.[0]).toMatchObject({ step: 'room' })
  })
})

describe('broadcastToObservers — 2b 방 뷰 전송 1회 캐시', () => {
  it('수신자별 빌더가 점유자 은신 판정을 관찰자 수와 무관하게 점유자당 1회만 한다', () => {
    const ids = ['actor', 'o1', 'o2', 'o3']
    const room = makeRoom({ roomId: 3, occupants: new Set(ids) })
    const sendToRoom = vi.fn<ObserverBroadcastDeps['sendToRoom']>()
    const resolveActorFlags = vi.fn((id: string) => (id === 'o2' ? HIDDEN_FLAGS : ''))
    const deps: ObserverBroadcastDeps = {
      sendToRoom,
      resolveCharacterName: (id) => `이름:${id}`,
      resolveActorFlags,
      logger: { error: vi.fn() },
    }

    broadcastToObservers(deps, room, 'actor', {
      observed: () => OBSERVED,
      killed: true,
      logFields: {},
    })
    const roomCall = sendToRoom.mock.calls.find(([, event]) => typeof event === 'function')
    const builder = roomCall?.[1]
    for (const observerId of ['o1', 'o2', 'o3']) eventFor(builder, observerId)

    expect(resolveActorFlags).toHaveBeenCalledTimes(ids.length)
    expect(eventFor(builder, 'o2')).toMatchObject({
      occupants: ids.map((id) => ({ characterId: id, name: `이름:${id}` })),
    })
  })
})
