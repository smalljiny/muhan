import { describe, expect, it, vi } from 'vitest'
import type { ServerEvent } from 'shared'
import { makeRoom } from '../../world/roomFixtures.testutil.js'
import { F_SET, PDINVI, PDMINV, PHIDDN, PINVIS } from '../../world/hexFlags.js'
import type { SendToRoom } from '../roomBroadcast.js'
import { notifyPrepareObserved, notifyRecallObserved } from './movementObservers.js'

/**
 * 귀환 관찰자 통지 — PDMINV 억제, 투명 행위자 생략(PDINVI 관찰자만), 은신 비억제(D5)를 고정한다.
 */

const ACTOR = 'actor'
const PLAIN = 'plain'
const SEER = 'seer'

function setup(opts: { name?: string | undefined; sendThrows?: boolean } = {}) {
  const room = makeRoom({ roomId: 7, occupants: new Set([ACTOR, PLAIN, SEER]) })
  const flags: Record<string, string> = { [SEER]: F_SET('', PDINVI) }
  const sendToRoom = vi.fn<SendToRoom>()
  if (opts.sendThrows === true) {
    sendToRoom.mockImplementation(() => {
      throw new Error('boom')
    })
  }
  const error = vi.fn()
  const name = 'name' in opts ? opts.name : '귀환자'
  const deps = {
    sendToRoom,
    resolveCharacterName: () => name,
    resolveActorFlags: (id: string) => flags[id] ?? '',
    logger: { error },
  }
  /** 실제로 받는 관찰자와 이벤트 — 송신 인자(이벤트 또는 빌더)를 점유자마다 푼다. */
  const received = (): Array<readonly [string, ServerEvent]> =>
    sendToRoom.mock.calls.flatMap(([, event, exclude]) =>
      [...room.occupants]
        .filter((id) => exclude?.has(id) !== true)
        .flatMap((id) => {
          const built = typeof event === 'function' ? event(id) : event
          return built === undefined ? [] : [[id, built] as const]
        }),
    )
  return { room, deps, sendToRoom, error, received }
}

const observed = (phase: 'vanished' | 'appeared'): ServerEvent => ({
  type: 'world:recallObserved',
  actor: { characterId: ACTOR, name: '귀환자' },
  phase,
})

describe('notifyRecallObserved', () => {
  it.each(['vanished', 'appeared'] as const)(
    '평범한 행위자의 %s 통지는 행위자를 뺀 점유자 전원이 받는다',
    (phase) => {
      const h = setup()
      notifyRecallObserved(h.deps, h.room, ACTOR, '', phase)
      expect(h.received()).toEqual([
        [PLAIN, observed(phase)],
        [SEER, observed(phase)],
      ])
      expect(h.sendToRoom.mock.calls[0]?.[2]).toEqual(new Set([ACTOR]))
    },
  )

  it('PDMINV 행위자면 보내지 않는다', () => {
    const h = setup()
    notifyRecallObserved(h.deps, h.room, ACTOR, F_SET('', PDMINV), 'vanished')
    expect(h.sendToRoom).not.toHaveBeenCalled()
  })

  it('투명 행위자는 PDINVI 관찰자만 받는다', () => {
    const h = setup()
    notifyRecallObserved(h.deps, h.room, ACTOR, F_SET('', PINVIS), 'appeared')
    expect(h.received()).toEqual([[SEER, observed('appeared')]])
  })

  it('은신 행위자는 억제하지 않는다', () => {
    const h = setup()
    notifyRecallObserved(h.deps, h.room, ACTOR, F_SET('', PHIDDN), 'vanished')
    expect(h.received().map(([id]) => id)).toEqual([PLAIN, SEER])
  })

  it('행위자 이름이 해석되지 않으면 보내지 않는다', () => {
    const h = setup({ name: undefined })
    notifyRecallObserved(h.deps, h.room, ACTOR, '', 'vanished')
    expect(h.sendToRoom).not.toHaveBeenCalled()
  })

  it('송신이 던져도 삼키고 로그만 남긴다', () => {
    const h = setup({ sendThrows: true })
    expect(() => notifyRecallObserved(h.deps, h.room, ACTOR, '', 'vanished')).not.toThrow()
    expect(h.error).toHaveBeenCalledTimes(1)
  })
})

describe('notifyPrepareObserved', () => {
  const prepareObserved: ServerEvent = {
    type: 'world:prepareObserved',
    actor: { characterId: ACTOR, name: '귀환자' },
  }

  it('평범한 행위자면 행위자를 뺀 점유자 전원이 받는다', () => {
    const h = setup()
    notifyPrepareObserved(h.deps, h.room, ACTOR, '')
    expect(h.received()).toEqual([
      [PLAIN, prepareObserved],
      [SEER, prepareObserved],
    ])
    expect(h.sendToRoom.mock.calls[0]?.[2]).toEqual(new Set([ACTOR]))
  })

  it('PDMINV 행위자도 억제하지 않는다(원본 :465)', () => {
    const h = setup()
    notifyPrepareObserved(h.deps, h.room, ACTOR, F_SET('', PDMINV))
    expect(h.received().map(([id]) => id)).toEqual([PLAIN, SEER])
  })

  it('투명 행위자는 PDINVI 관찰자만 받는다', () => {
    const h = setup()
    notifyPrepareObserved(h.deps, h.room, ACTOR, F_SET('', PINVIS))
    expect(h.received()).toEqual([[SEER, prepareObserved]])
  })

  it('행위자 이름이 해석되지 않으면 보내지 않는다', () => {
    const h = setup({ name: '' })
    notifyPrepareObserved(h.deps, h.room, ACTOR, '')
    expect(h.sendToRoom).not.toHaveBeenCalled()
  })

  it('송신이 던져도 삼키고 로그만 남긴다', () => {
    const h = setup({ sendThrows: true })
    expect(() => notifyPrepareObserved(h.deps, h.room, ACTOR, '')).not.toThrow()
    expect(h.error).toHaveBeenCalledTimes(1)
  })
})
