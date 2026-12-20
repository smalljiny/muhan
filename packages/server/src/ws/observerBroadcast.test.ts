import { describe, it, expect, vi } from 'vitest'
import type { ServerEvent } from 'shared'
import {
  HIDDEN_FLAGS,
  makeCreature,
  makeRoom,
  makeRoomViewSources,
} from '../world/roomFixtures.testutil.js'
import { F_SET, PDINVI, PINVIS } from '../world/hexFlags.js'
import {
  actorObservedFor,
  actorRefFor,
  broadcastToObservers,
  type ObserverBroadcastDeps,
  type ObserverRoomViewDeps,
} from './observerBroadcast.js'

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
  const deps: ObserverRoomViewDeps = {
    ...makeRoomViewSources(),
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
    expect(h.sendToRoom).toHaveBeenCalledWith(h.room, expect.any(Function), new Set(['actor']))
    expect(eventFor(h.sendToRoom.mock.calls[0]?.[1])).toBe(OBSERVED)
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
    expect(h.sendToRoom).toHaveBeenCalledWith(
      h.room,
      expect.any(Function),
      new Set(['actor', 'target']),
    )
    expect(eventFor(h.sendToRoom.mock.calls[0]?.[1])).toBe(OBSERVED)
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
    expect(otherView.occupants.map((o) => o.characterId)).toEqual(['other', 'actor'])
    expect(hiderView.occupants.map((o) => o.characterId)).toEqual(['hider', 'other', 'actor'])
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
    const deps: ObserverRoomViewDeps = {
      ...makeRoomViewSources(),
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
    // 2a도 수신자별 빌더라 type으로 가를 수 없다 — 송신 순서(2a → 2b)로 2b 호출을 고른다.
    const roomCall = sendToRoom.mock.calls[1]
    const builder = roomCall?.[1]
    for (const observerId of ['o1', 'o2', 'o3']) eventFor(builder, observerId)

    expect(resolveActorFlags).toHaveBeenCalledTimes(ids.length)
    expect(eventFor(builder, 'o2')).toMatchObject({
      occupants: ids.map((id) => ({ characterId: id, name: `이름:${id}` })),
    })
  })
})

/**
 * 2a 투명 필터(스펙 §3.9 행 5, D13) — 행위자 또는 `subjectIds`의 플레이어 대상이 관찰자에게 `isInvisibleTo`면
 * 그 관찰자를 2a에서 뺀다. 2b 사망 `world:room`은 이 필터를 쓰지 않는다.
 */
describe('broadcastToObservers — 2a 투명 행위자·대상 필터', () => {
  const INVISIBLE = F_SET('', PINVIS)
  const SEER = F_SET('', PDINVI)
  const OBSERVERS = ['plain', 'seer'] as const

  function visibilityHarness(flags: Readonly<Record<string, string>>) {
    const room = makeRoom({ roomId: 3, occupants: new Set(['actor', 'target', ...OBSERVERS]) })
    const sendToRoom = vi.fn<ObserverBroadcastDeps['sendToRoom']>()
    const resolveActorFlags = vi.fn((id: string) => flags[id] ?? '')
    const deps: ObserverRoomViewDeps = {
      ...makeRoomViewSources(),
      sendToRoom,
      resolveCharacterName: (id) => `이름:${id}`,
      resolveActorFlags,
      logger: { error: vi.fn() },
    }
    return { room, sendToRoom, resolveActorFlags, deps }
  }

  /** n번째 송신 호출의 이벤트(또는 빌더)를 관찰자마다 풀어 실제로 받는 관찰자 id를 돌려준다. */
  function deliveredTo(
    h: ReturnType<typeof visibilityHarness>,
    callIndex: number,
    recipients: readonly string[] = OBSERVERS,
  ): string[] {
    const event = h.sendToRoom.mock.calls[callIndex]?.[1]
    return recipients.filter((id) => eventFor(event, id) !== undefined)
  }

  it('투명 행위자의 2a는 PDINVI 없는 관찰자에게 0건, PDINVI 관찰자에게 1건이다', () => {
    const h = visibilityHarness({ actor: INVISIBLE, seer: SEER })

    broadcastToObservers(h.deps, h.room, 'actor', {
      observed: () => OBSERVED,
      killed: false,
      logFields: {},
    })

    expect(h.sendToRoom).toHaveBeenCalledTimes(1)
    expect(deliveredTo(h, 0)).toEqual(['seer'])
    expect(eventFor(h.sendToRoom.mock.calls[0]?.[1], 'seer')).toBe(OBSERVED)
  })

  it('subjectIds의 대상이 투명하면 PDINVI 없는 관찰자에게 0건, PDINVI 관찰자에게 1건이다', () => {
    const h = visibilityHarness({ target: INVISIBLE, seer: SEER })

    broadcastToObservers(h.deps, h.room, 'actor', {
      observed: () => OBSERVED,
      killed: false,
      logFields: {},
      alsoExclude: ['target'],
      subjectIds: ['target'],
    })

    expect(deliveredTo(h, 0)).toEqual(['seer'])
  })

  it('행위자·대상이 투명하지 않으면 관찰자 PDINVI와 무관하게 모두 받는다', () => {
    const h = visibilityHarness({ seer: SEER })

    broadcastToObservers(h.deps, h.room, 'actor', {
      observed: () => OBSERVED,
      killed: false,
      logFields: {},
      subjectIds: ['target'],
    })

    expect(deliveredTo(h, 0)).toEqual(['plain', 'seer'])
  })

  it('행위자·대상이 투명하지 않으면 2a 빌더는 관찰자 id로 flags를 읽지 않는다', () => {
    const h = visibilityHarness({ seer: SEER })

    broadcastToObservers(h.deps, h.room, 'actor', {
      observed: () => OBSERVED,
      killed: false,
      logFields: {},
      subjectIds: ['target'],
    })
    deliveredTo(h, 0)

    const reads = h.resolveActorFlags.mock.calls.map(([id]) => id)
    expect(reads).not.toContain('plain')
    expect(reads).not.toContain('seer')
  })

  it('subjectIds를 주지 않으면 대상의 투명은 2a를 거르지 않는다(행위자만 본다)', () => {
    const h = visibilityHarness({ target: INVISIBLE })

    broadcastToObservers(h.deps, h.room, 'actor', {
      observed: () => OBSERVED,
      killed: false,
      logFields: {},
    })

    expect(deliveredTo(h, 0)).toEqual(['plain', 'seer'])
  })

  it('은신(PHIDDN) 행위자는 2a 필터 대상이 아니다(isInvisibleTo만 본다, D12)', () => {
    const h = visibilityHarness({ actor: HIDDEN_FLAGS })

    broadcastToObservers(h.deps, h.room, 'actor', {
      observed: () => OBSERVED,
      killed: false,
      logFields: {},
    })

    expect(deliveredTo(h, 0)).toEqual(['plain', 'seer'])
  })

  it('행위자·대상 flags는 관찰자 수와 무관하게 송신 시점에 1회씩만 읽는다', () => {
    const h = visibilityHarness({ actor: INVISIBLE, seer: SEER })

    broadcastToObservers(h.deps, h.room, 'actor', {
      observed: () => OBSERVED,
      killed: false,
      logFields: {},
      subjectIds: ['target'],
    })
    expect(h.resolveActorFlags).not.toHaveBeenCalledWith('actor')
    deliveredTo(h, 0, ['plain', 'seer', 'plain', 'seer'])

    const reads = h.resolveActorFlags.mock.calls.map(([id]) => id)
    expect(reads.filter((id) => id === 'actor')).toHaveLength(1)
    expect(reads.filter((id) => id === 'target')).toHaveLength(1)
  })

  it('killed면 투명 행위자여도 2b world:room은 exclude 외 전원에게 간다', () => {
    const h = visibilityHarness({ actor: INVISIBLE, seer: SEER })

    broadcastToObservers(h.deps, h.room, 'actor', {
      observed: () => OBSERVED,
      killed: true,
      logFields: {},
      subjectIds: ['target'],
    })

    expect(h.sendToRoom).toHaveBeenCalledTimes(2)
    expect(h.sendToRoom.mock.calls[1]?.[2]).toEqual(new Set(['actor']))
    expect(deliveredTo(h, 1, ['plain', 'seer', 'target'])).toEqual(['plain', 'seer', 'target'])
    expect(eventFor(h.sendToRoom.mock.calls[1]?.[1], 'plain')?.type).toBe('world:room')
  })
})

describe('actorRefFor', () => {
  const CASTER = { characterId: 'caster', name: '시전자' }
  const INVISIBLE = F_SET('', PINVIS)
  const SEER = F_SET('', PDINVI)

  /** flags 표로 리졸버를 만들고 호출 인자를 기록한다. */
  function resolverOf(flagsById: Readonly<Record<string, string>>) {
    return vi.fn((id: string) => flagsById[id] ?? '')
  }

  it('시전자가 투명하고 수신자에게 PDINVI가 없으면 null이다 (D20 — "누군가")', () => {
    const resolve = resolverOf({ caster: INVISIBLE })

    expect(actorRefFor(resolve, CASTER, 'target')).toBeNull()
  })

  it('시전자가 투명해도 수신자가 PDINVI면 시전자 참조를 그대로 돌려준다', () => {
    const resolve = resolverOf({ caster: INVISIBLE, target: SEER })

    expect(actorRefFor(resolve, CASTER, 'target')).toEqual(CASTER)
  })

  it('시전자가 투명하지 않으면 시전자 참조를 그대로 돌려주고 수신자 flags를 읽지 않는다', () => {
    const resolve = resolverOf({})

    expect(actorRefFor(resolve, CASTER, 'target')).toEqual(CASTER)
    expect(resolve.mock.calls.map(([id]) => id)).toEqual(['caster'])
  })

  it('수신자가 시전자 본인이면 투명해도 null이 아니다 (본인 예외)', () => {
    const resolve = resolverOf({ caster: INVISIBLE })

    expect(actorRefFor(resolve, CASTER, 'caster')).toEqual(CASTER)
  })
})

describe('actorObservedFor', () => {
  const INVISIBLE = F_SET('', PINVIS)
  const SEER = F_SET('', PDINVI)

  /** flags 표로 리졸버를 만들고 호출 인자를 기록한다. */
  function resolverOf(flagsById: Readonly<Record<string, string>>) {
    return vi.fn((id: string) => flagsById[id] ?? '')
  }

  /** 빌더면 관찰자 기준으로 풀고, 고정 이벤트면 그대로 돌려준다. */
  function resolveFor(sent: ReturnType<typeof actorObservedFor>, observerId: string) {
    return typeof sent === 'function' ? sent(observerId) : sent
  }

  it('행위자가 투명하지 않으면 고정 이벤트(같은 참조)를 돌려주고 관찰자 flags를 읽지 않는다', () => {
    const resolve = resolverOf({})

    const sent = actorObservedFor(resolve, OBSERVED, 'actor')

    expect(sent).toBe(OBSERVED)
    expect(resolve.mock.calls.map(([id]) => id)).toEqual(['actor'])
  })

  it('투명 행위자를 감지 못하는 관찰자에게는 undefined를 돌려준다', () => {
    const sent = actorObservedFor(resolverOf({ actor: INVISIBLE }), OBSERVED, 'actor')

    expect(typeof sent).toBe('function')
    expect(resolveFor(sent, 'other')).toBeUndefined()
  })

  it('투명 행위자라도 PDINVI 관찰자에게는 이벤트를 그대로 돌려준다', () => {
    const sent = actorObservedFor(resolverOf({ actor: INVISIBLE, seer: SEER }), OBSERVED, 'actor')

    expect(resolveFor(sent, 'seer')).toBe(OBSERVED)
  })

  it('관찰자 3명을 순회해도 행위자 flags는 1회만 합성한다', () => {
    const resolve = resolverOf({ actor: INVISIBLE, seer: SEER })
    const sent = actorObservedFor(resolve, OBSERVED, 'actor')

    const results = ['o1', 'seer', 'o2'].map((id) => resolveFor(sent, id))

    expect(results).toEqual([undefined, OBSERVED, undefined])
    expect(resolve.mock.calls.filter(([id]) => id === 'actor')).toHaveLength(1)
  })
})
