import { describe, it, expect, vi } from 'vitest'
import type { RoomNode, ServerEvent } from 'shared'
import { F_SET, PDINVI, PINVIS } from '../../world/hexFlags.js'
import { makeRoom } from '../../world/roomFixtures.testutil.js'
import { createRoomBroadcast } from '../roomBroadcast.js'
import type { ObserverBroadcastDeps } from '../observerBroadcast.js'
import { notifyBankObservers } from './bankObservers.js'

/**
 * 은행 관찰자 통지 — 본인을 뺀 방 점유자에게 `bank:observed{action, actor, items}`(스펙 §3.2, 상점 관찰 선례).
 * 원문 bank.c:181·:252·:475·:583 `broadcast_rom`. 실제 방 송신기(`createRoomBroadcast`)로 수신자별 격리까지 본다.
 */

const ACTOR_ID = 'actor'
const OBSERVER_ID = 'observer'
const SEER_ID = 'seer'

function setup(
  options: {
    flags?: Record<string, string>
    names?: Record<string, string | undefined>
    failFor?: string
  } = {},
) {
  const room: RoomNode = makeRoom({
    roomId: 1027,
    occupants: new Set([ACTOR_ID, OBSERVER_ID, SEER_ID]),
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

describe('notifyBankObservers', () => {
  it('본인을 뺀 점유자에게 1건씩 bank:observed{store, actor, items}를 보낸다', () => {
    const h = setup()

    notifyBankObservers(h.deps, h.room, ACTOR_ID, { action: 'store', items: ['장검', '방패'] })

    expect(recipients(h.received)).toEqual([OBSERVER_ID, SEER_ID].sort())
    for (const { event } of h.received) {
      expect(event).toEqual({
        type: 'bank:observed',
        action: 'store',
        actor: { characterId: ACTOR_ID, name: '행위자' },
        items: ['장검', '방패'],
      })
    }
  })

  it('투명 행위자는 PDINVI 없는 관찰자에게 보내지 않고 PDINVI 관찰자에게는 보낸다', () => {
    const h = setup({ flags: { [ACTOR_ID]: F_SET('', PINVIS), [SEER_ID]: F_SET('', PDINVI) } })

    notifyBankObservers(h.deps, h.room, ACTOR_ID, { action: 'store', items: ['장검'] })

    expect(recipients(h.received)).toEqual([SEER_ID])
  })

  it('행위자 이름이 해석되지 않으면 아무에게도 보내지 않는다', () => {
    for (const name of [undefined, '']) {
      const h = setup({ names: { [ACTOR_ID]: name } })

      notifyBankObservers(h.deps, h.room, ACTOR_ID, { action: 'store', items: ['장검'] })

      expect(h.received).toEqual([])
    }
  })

  it('보낼 물건 이름이 없으면 보내지 않는다', () => {
    const h = setup()

    notifyBankObservers(h.deps, h.room, ACTOR_ID, { action: 'store', items: [] })

    expect(h.received).toEqual([])
  })

  it('한 관찰자 송신이 실패해도 나머지에게 계속 보내고 로그를 남긴다', () => {
    const h = setup({ failFor: OBSERVER_ID })

    notifyBankObservers(h.deps, h.room, ACTOR_ID, { action: 'store', items: ['장검'] })

    expect(recipients(h.received)).toEqual([SEER_ID])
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
      notifyBankObservers(deps, h.room, ACTOR_ID, { action: 'store', items: ['장검'] })
    }).not.toThrow()
    expect(h.logger.error).toHaveBeenCalledTimes(1)
  })
})
