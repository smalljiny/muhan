import { describe, it, expect, vi } from 'vitest'
import type { ServerEvent } from 'shared'
import { makeCreature, makeRoom } from '../world/roomFixtures.testutil.js'
import { broadcastToObservers, type ObserverBroadcastDeps } from './observerBroadcast.js'

/**
 * 관찰자 전송 공용 함수 — 2a 관찰자 통지(이름 해석·생략)·2b 사망 방 뷰·하위 단계별 격리를 검증한다.
 * attack·cast 핸들러가 함께 쓴다.
 */

const OBSERVED: ServerEvent = { type: 'system:reload', reason: '관찰자 테스트' }

function harness(options: { name?: string; throwOn?: ServerEvent['type'] } = {}) {
  const room = makeRoom({ roomId: 3, occupants: new Set(['actor', 'other']) })
  const sendToRoom = vi.fn<ObserverBroadcastDeps['sendToRoom']>((_room, event) => {
    if (event.type === options.throwOn) throw new Error('boom')
  })
  const logger = { error: vi.fn() }
  const deps: ObserverBroadcastDeps = {
    sendToRoom,
    resolveCharacterName: (id) => (id === 'actor' ? options.name : undefined),
    logger,
  }
  return { room, sendToRoom, logger, deps }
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

    expect(h.sendToRoom.mock.calls.map(([, event, exclude]) => [event.type, exclude])).toEqual([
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

    const sent = h.sendToRoom.mock.calls.map(([, event]) => event.type)
    expect(sent).toEqual(['system:reload', 'world:room'])
  })

  it('2a가 던져도 2b를 보내고 로그 필드에 step·roomId를 붙여 1회 기록한다', () => {
    const h = harness({ name: '행위자', throwOn: 'system:reload' })

    broadcastToObservers(h.deps, h.room, 'actor', {
      observed: () => OBSERVED,
      killed: true,
      logFields: { actorId: 'actor' },
    })

    expect(h.sendToRoom.mock.calls.map(([, event]) => event.type)).toEqual([
      'system:reload',
      'world:room',
    ])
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
