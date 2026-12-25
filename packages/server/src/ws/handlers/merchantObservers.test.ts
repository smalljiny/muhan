import { describe, it, expect, vi } from 'vitest'
import type { RoomNode, ServerEvent } from 'shared'
import { F_SET, PDINVI, PINVIS } from '../../world/hexFlags.js'
import { makeRoom } from '../../world/roomFixtures.testutil.js'
import { createRoomBroadcast } from '../roomBroadcast.js'
import type { ObserverBroadcastDeps } from '../observerBroadcast.js'
import { notifyMerchantObservers } from './merchantObservers.js'

/**
 * 몬스터 상점 관찰자 통지 — 본인을 뺀 방 점유자에게 `merchant:observed`(스펙 §3.5, `notifyShopObservers` 선례).
 * 실제 방 송신기(`createRoomBroadcast`)를 써서 수신자별 격리까지 함께 확인한다.
 */

const ACTOR_ID = 'actor'
const OBSERVER_ID = 'observer'
const SEER_ID = 'seer'
const OTHER_ID = 'other'

const PURCHASE = { merchant: '문주', item: '단검', amount: 10 } as const

function setup(
  options: {
    flags?: Record<string, string>
    names?: Record<string, string | undefined>
    failFor?: string
  } = {},
) {
  const room: RoomNode = makeRoom({
    roomId: 100,
    occupants: new Set([ACTOR_ID, OBSERVER_ID, SEER_ID, OTHER_ID]),
  })
  const received: { id: string; event: ServerEvent }[] = []
  const logger = { error: vi.fn() }
  const sendToRoom = createRoomBroadcast({
    sendToCharacter: (id, event) => {
      if (id === options.failFor) throw new Error('송신 실패')
      received.push({ id, event })
    },
    logger,
  })
  const names = options.names ?? { [ACTOR_ID]: '행위자' }
  const deps: ObserverBroadcastDeps = {
    sendToRoom,
    resolveCharacterName: (id) => names[id],
    resolveActorFlags: (id) => options.flags?.[id] ?? '',
    logger,
  }
  return { room, received, logger, deps }
}

function recipients(received: { id: string }[]): string[] {
  return received.map(({ id }) => id).sort()
}

describe('notifyMerchantObservers', () => {
  it('본인을 뺀 점유자 전원에게 merchant:observed{actor, merchant, item, amount}를 보낸다', () => {
    const h = setup()

    notifyMerchantObservers(h.deps, h.room, ACTOR_ID, PURCHASE)

    expect(recipients(h.received)).toEqual([OBSERVER_ID, OTHER_ID, SEER_ID].sort())
    for (const { event } of h.received) {
      expect(event).toEqual({
        type: 'merchant:observed',
        actor: { characterId: ACTOR_ID, name: '행위자' },
        merchant: '문주',
        item: '단검',
        amount: 10,
      })
    }
  })

  it('투명 행위자는 PDINVI 없는 관찰자에게 보내지 않고 PDINVI 관찰자에게는 보낸다', () => {
    const h = setup({ flags: { [ACTOR_ID]: F_SET('', PINVIS), [SEER_ID]: F_SET('', PDINVI) } })

    notifyMerchantObservers(h.deps, h.room, ACTOR_ID, PURCHASE)

    expect(recipients(h.received)).toEqual([SEER_ID])
  })

  it('행위자 이름이 해석되지 않으면 아무에게도 보내지 않는다', () => {
    for (const name of [undefined, '']) {
      const h = setup({ names: { [ACTOR_ID]: name } })

      notifyMerchantObservers(h.deps, h.room, ACTOR_ID, PURCHASE)

      expect(h.received).toEqual([])
    }
  })

  it('한 관찰자 송신이 실패해도 나머지 관찰자에게 계속 보내고 로그를 남긴다', () => {
    const h = setup({ failFor: OBSERVER_ID })

    notifyMerchantObservers(h.deps, h.room, ACTOR_ID, PURCHASE)

    expect(recipients(h.received)).toEqual([OTHER_ID, SEER_ID].sort())
    expect(h.logger.error).toHaveBeenCalledTimes(1)
  })

  it('방 송신기 자체가 던져도 밖으로 던지지 않고 로그를 남긴다', () => {
    const h = setup()
    const deps: ObserverBroadcastDeps = {
      ...h.deps,
      sendToRoom: () => {
        throw new Error('전송 실패')
      },
    }

    expect(() => {
      notifyMerchantObservers(deps, h.room, ACTOR_ID, PURCHASE)
    }).not.toThrow()
    expect(h.logger.error).toHaveBeenCalledTimes(1)
  })
})
