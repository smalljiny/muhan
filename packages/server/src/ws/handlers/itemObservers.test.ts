import { describe, it, expect, vi } from 'vitest'
import type { RoomNode, ServerEvent } from 'shared'
import {
  flagsHex,
  makeItem,
  makeRoom,
  makeRoomViewSources,
  NO_FLAGS,
} from '../../world/roomFixtures.testutil.js'
import { PDINVI, PINVIS } from '../../world/hexFlags.js'
import type { RecipientEventBuilder, SendToRoom } from '../roomBroadcast.js'
import { roomViewFor, sendItemObservers, type ItemObservedPayload } from './itemObservers.js'

/**
 * 아이템 명령 관찰자 통지 헬퍼 — 줍기·버리기·넣기·꺼내기가 공유한다.
 *
 * 본인을 뺀 방 점유자에게 `item:observed` → (선택) `world:room`을 보낸다. 두 하위 단계는 각각 격리되고,
 * 행위자 이름이 해석되지 않으면 관찰 통지만 생략한다. 투명 행위자는 감지 못하는 관찰자에게 통지하지 않는다.
 */

const ACTOR = 'char-1'
const OBSERVER = 'char-2'

const DROP: ItemObservedPayload = {
  action: 'drop',
  itemNames: ['장검'],
  containerName: null,
  amount: null,
  wearflag: null,
}

function setup(overrides: { name?: string; flags?: Record<string, string> } = {}) {
  const room: RoomNode = makeRoom({
    roomId: 7,
    items: [makeItem('i-1', '방패')],
    occupants: new Set([ACTOR, OBSERVER]),
  })
  const sendToRoom = vi.fn<SendToRoom>()
  const flags = overrides.flags ?? {}
  const deps = {
    sendToRoom,
    ...makeRoomViewSources(),
    resolveCharacterName: (id: string): string | undefined =>
      id === ACTOR ? ('name' in overrides ? overrides.name : '무한도사') : '관찰자',
    resolveActorFlags: (id: string): string => flags[id] ?? NO_FLAGS,
    logger: { error: vi.fn() },
  }
  return { room, deps, sendToRoom }
}

/** sendToRoom 둘째 인자를 수신자 기준 이벤트로 푼다(빌더면 호출한다). */
function eventFor(
  sent: ServerEvent | RecipientEventBuilder | undefined,
  recipientId: string,
): ServerEvent | undefined {
  if (sent === undefined) return undefined
  return typeof sent === 'function' ? sent(recipientId) : sent
}

describe('sendItemObservers', () => {
  it('roomView:true면 본인을 빼고 item:observed → world:room 순서로 보낸다', () => {
    const { room, deps, sendToRoom } = setup()

    sendItemObservers(deps, room, ACTOR, DROP, { roomView: true })

    expect(sendToRoom).toHaveBeenCalledTimes(2)
    const [first, second] = sendToRoom.mock.calls
    expect(first?.[0]).toBe(room)
    expect(first?.[2]).toEqual(new Set([ACTOR]))
    expect(eventFor(first?.[1], OBSERVER)).toEqual({
      type: 'item:observed',
      actor: { characterId: ACTOR, name: '무한도사' },
      ...DROP,
    })
    expect(second?.[2]).toEqual(new Set([ACTOR]))
    expect(eventFor(second?.[1], OBSERVER)).toMatchObject({ type: 'world:room', roomId: 7 })
  })

  it('roomView:false면 world:room을 보내지 않는다', () => {
    const { room, deps, sendToRoom } = setup()

    sendItemObservers(deps, room, ACTOR, DROP, { roomView: false })

    expect(sendToRoom).toHaveBeenCalledTimes(1)
    expect(eventFor(sendToRoom.mock.calls[0]?.[1], OBSERVER)).toMatchObject({
      type: 'item:observed',
    })
  })

  it.each([
    ['undefined', undefined],
    ['빈 문자열', ''],
  ])('행위자 이름이 %s면 관찰 통지만 생략하고 방 뷰는 보낸다', (_label, name) => {
    const { room, deps, sendToRoom } = setup({ name })

    sendItemObservers(deps, room, ACTOR, DROP, { roomView: true })

    expect(sendToRoom).toHaveBeenCalledTimes(1)
    expect(eventFor(sendToRoom.mock.calls[0]?.[1], OBSERVER)).toMatchObject({ type: 'world:room' })
  })

  it('첫 단계가 던져도 둘째 단계를 실행하고 함수는 던지지 않는다', () => {
    const { room, deps, sendToRoom } = setup()
    const boom = new Error('boom')
    sendToRoom.mockImplementationOnce(() => {
      throw boom
    })

    expect(() => sendItemObservers(deps, room, ACTOR, DROP, { roomView: true })).not.toThrow()

    expect(sendToRoom).toHaveBeenCalledTimes(2)
    expect(eventFor(sendToRoom.mock.calls[1]?.[1], OBSERVER)).toMatchObject({ type: 'world:room' })
    expect(deps.logger.error).toHaveBeenCalledTimes(1)
    expect(deps.logger.error.mock.calls[0]?.[0]).toMatchObject({
      err: boom,
      step: 'observed',
      actorId: ACTOR,
      roomId: 7,
    })
  })

  it('둘째 단계가 던져도 함수는 던지지 않고 room 단계 로그를 남긴다', () => {
    const { room, deps, sendToRoom } = setup()
    sendToRoom
      .mockImplementationOnce(() => undefined)
      .mockImplementationOnce(() => {
        throw new Error('room boom')
      })

    expect(() => sendItemObservers(deps, room, ACTOR, DROP, { roomView: true })).not.toThrow()

    expect(deps.logger.error.mock.calls[0]?.[0]).toMatchObject({ step: 'room' })
  })

  it('투명(PINVIS) 행위자의 관찰 통지는 감지 못하는 관찰자에게 가지 않고 PDINVI 관찰자에게는 간다', () => {
    const invisible = setup({ flags: { [ACTOR]: flagsHex(PINVIS) } })
    sendItemObservers(invisible.deps, invisible.room, ACTOR, DROP, { roomView: false })
    expect(eventFor(invisible.sendToRoom.mock.calls[0]?.[1], OBSERVER)).toBeUndefined()

    const detecting = setup({ flags: { [ACTOR]: flagsHex(PINVIS), [OBSERVER]: flagsHex(PDINVI) } })
    sendItemObservers(detecting.deps, detecting.room, ACTOR, DROP, { roomView: false })
    expect(eventFor(detecting.sendToRoom.mock.calls[0]?.[1], OBSERVER)).toMatchObject({
      type: 'item:observed',
    })
  })
})

describe('roomViewFor', () => {
  it('관찰자 기준 world:room 이벤트를 만든다(본인은 점유자에 남는다)', () => {
    const { room, deps } = setup()

    const view = roomViewFor(deps, room, ACTOR)

    expect(view).toMatchObject({ type: 'world:room', roomId: 7 })
    if (view.type !== 'world:room') throw new Error('world:room이 아니다')
    expect(view.occupants.map((o) => o.characterId)).toContain(ACTOR)
  })
})
